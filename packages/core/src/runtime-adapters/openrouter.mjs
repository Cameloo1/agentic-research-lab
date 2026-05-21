import path from "node:path";
import { RuntimeAdapter, RUNTIME_KINDS } from "./interface.mjs";
import {
  appendJsonl,
  readJson,
  sha256File,
  writeJson,
  writeText
} from "../fs-utils.mjs";
import { createDryRunFolder } from "../run-ledger/index.mjs";
import { refreshRunArtifacts } from "../run-ledger/finalize.mjs";
import { validateNetworkPolicy } from "../permissions/policy.mjs";

const DEFAULT_ENDPOINT = "https://openrouter.ai/api/v1/chat/completions";
const DEFAULT_MODEL = "openai/gpt-5.4-mini";

function redactRequest(request) {
  return {
    ...request,
    headers: {
      ...request.headers,
      Authorization: request.headers.Authorization ? "Bearer <redacted>" : undefined
    }
  };
}

function modelMessage(response) {
  return response?.choices?.[0]?.message?.content ?? "";
}

function isLocalEndpoint(endpoint) {
  try {
    const host = new URL(endpoint).hostname;
    return host === "localhost" || host === "127.0.0.1" || host === "::1";
  } catch {
    return false;
  }
}

function assertObjectiveAllowsEndpoint(objective, endpoint) {
  if (isLocalEndpoint(endpoint)) return;
  const result = validateNetworkPolicy(endpoint, objective?.permissions);
  if (!result.allowed) {
    throw new Error(`OpenRouter endpoint denied by objective permissions: ${result.reason}`);
  }
}

export class OpenRouterRuntimeAdapter extends RuntimeAdapter {
  constructor({
    apiKey = process.env.OPENROUTER_API_KEY,
    endpoint = process.env.OPENROUTER_BASE_URL ?? DEFAULT_ENDPOINT,
    model = process.env.OPENROUTER_MODEL ?? DEFAULT_MODEL,
    title = "Autoresearch Lab",
    referer = "https://autoresearch.local",
    fetchImpl = globalThis.fetch
  } = {}) {
    super(RUNTIME_KINDS.openrouterModel);
    this.apiKey = apiKey;
    this.endpoint = endpoint;
    this.model = model;
    this.title = title;
    this.referer = referer;
    this.fetchImpl = fetchImpl;
  }

  locate() {
    return {
      found: Boolean(this.apiKey),
      model: this.model,
      endpoint: this.endpoint,
      missing: this.apiKey ? [] : ["OPENROUTER_API_KEY"]
    };
  }

  buildPrompt(objective) {
    return [
      `Objective ID: ${objective.id}`,
      `Title: ${objective.title}`,
      `Goal: ${objective.goal}`,
      `Domain: ${objective.domain}`,
      `Risk: ${objective.risk_level}`,
      "",
      "Return a concise Autoresearch execution note with:",
      "1. a hypothesis",
      "2. an experiment plan",
      "3. evidence needed",
      "4. explicit unknowns",
      "",
      "Do not claim tests passed. Do not claim code changed. Keep unsupported claims visible."
    ].join("\n");
  }

  buildRequest({ objective, maxTokens = 700, reasoningEffort = null }) {
    const body = {
      model: this.model,
      messages: [
        {
          role: "system",
          content: "You are an Autoresearch runtime worker. Be concise, evidence-first, and do not fabricate results."
        },
        {
          role: "user",
          content: this.buildPrompt(objective)
        }
      ],
      temperature: 0,
      max_tokens: maxTokens
    };
    if (reasoningEffort) {
      body.reasoning = { effort: reasoningEffort };
    }
    return body;
  }

  async run({
    objective,
    objectiveRaw,
    repoRoot,
    runId,
    timeoutMs = 120000,
    maxTokens,
    reasoningEffort = null
  }) {
    if (!this.fetchImpl) throw new Error("fetch is not available in this Node runtime");
    if (!this.apiKey) throw new Error("OPENROUTER_API_KEY is required for OpenRouter runtime");
    assertObjectiveAllowsEndpoint(objective, this.endpoint);

    const foundation = await createDryRunFolder({ objective, objectiveRaw, repoRoot, runId });
    const runRoot = foundation.runRoot;
    const startedAt = new Date().toISOString();
    const body = this.buildRequest({ objective, maxTokens, reasoningEffort });
    const headers = {
      Authorization: `Bearer ${this.apiKey}`,
      "Content-Type": "application/json",
      "HTTP-Referer": this.referer,
      "X-OpenRouter-Title": this.title
    };
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), timeoutMs);

    await appendJsonl(path.join(runRoot, "events.jsonl"), {
      event_id: "event_openrouter_request_started",
      run_id: foundation.runId,
      sequence: 2000,
      timestamp: startedAt,
      type: "runtime.openrouter_request_started",
      producer: "openrouter-adapter",
      payload: { model: this.model, endpoint: this.endpoint, reasoning: Boolean(reasoningEffort) }
    });
    await writeJson(path.join(runRoot, "logs", "openrouter-request.json"), redactRequest({ endpoint: this.endpoint, headers, body }));

    let httpStatus = 0;
    let responseJson = null;
    let responseText = "";
    try {
      const response = await this.fetchImpl(this.endpoint, {
        method: "POST",
        headers,
        body: JSON.stringify(body),
        signal: controller.signal
      });
      httpStatus = response.status;
      responseText = await response.text();
      try {
        responseJson = JSON.parse(responseText);
      } catch {
        responseJson = { raw: responseText };
      }
    } finally {
      clearTimeout(timeout);
    }

    await writeText(path.join(runRoot, "logs", "openrouter-response.raw.json"), `${responseText}\n`);
    await writeJson(path.join(runRoot, "logs", "openrouter-response.json"), responseJson);
    if (httpStatus < 200 || httpStatus >= 300) {
      await appendJsonl(path.join(runRoot, "events.jsonl"), {
        event_id: "event_openrouter_request_failed",
        run_id: foundation.runId,
        sequence: 2001,
        timestamp: new Date().toISOString(),
        type: "runtime.openrouter_request_failed",
        producer: "openrouter-adapter",
        payload: { model: this.model, http_status: httpStatus }
      });
      throw new Error(`OpenRouter request failed with status ${httpStatus}`);
    }

    const finalMessage = modelMessage(responseJson);
    await writeText(path.join(runRoot, "artifacts", "final-message.md"), `${finalMessage.trim()}\n`);

    const manifest = await readJson(path.join(runRoot, "manifest.json"));
    manifest.runtime.kind = "openrouter_model";
    manifest.runtime.codex_source = "none";
    manifest.runtime.openrouter_model = responseJson.model ?? this.model;
    manifest.runtime.openrouter_endpoint = this.endpoint;
    manifest.summary.codex_execution = false;
    manifest.summary.model_execution = true;
    manifest.summary.openrouter_http_status = httpStatus;
    manifest.summary.openrouter_usage = responseJson.usage ?? null;
    manifest.summary.reasoning_header_used = Boolean(reasoningEffort);
    manifest.updated_at = new Date().toISOString();
    await writeJson(path.join(runRoot, "manifest.json"), manifest);

    await appendJsonl(path.join(runRoot, "events.jsonl"), {
      event_id: "event_openrouter_response_received",
      run_id: foundation.runId,
      sequence: 2002,
      timestamp: manifest.updated_at,
      type: "runtime.openrouter_response_received",
      producer: "openrouter-adapter",
      payload: {
        model: manifest.runtime.openrouter_model,
        http_status: httpStatus,
        usage: responseJson.usage ?? null
      }
    });

    const finalMessageHash = await sha256File(path.join(runRoot, "artifacts", "final-message.md"));
    const evidence = await readJson(path.join(runRoot, "evidence.json"));
    for (const item of evidence) {
      if (item.uri === "artifacts/final-message.md") {
        item.hash = finalMessageHash;
        item.summary = "Final message artifact exists and is hashed after OpenRouter model execution.";
        item.producer = "openrouter-adapter";
      }
    }
    evidence.push({
      evidence_id: "evidence_openrouter_response",
      run_id: foundation.runId,
      type: "artifact",
      summary: `OpenRouter model response captured from ${manifest.runtime.openrouter_model}.`,
      uri: "logs/openrouter-response.json",
      hash: await sha256File(path.join(runRoot, "logs", "openrouter-response.json")),
      created_at: new Date().toISOString(),
      producer: "openrouter-adapter",
      strength: "medium"
    });
    evidence.push({
      evidence_id: "evidence_openrouter_final_message",
      run_id: foundation.runId,
      type: "codex_final_message",
      summary: "Model-backed final message artifact was written.",
      uri: "artifacts/final-message.md",
      hash: finalMessageHash,
      created_at: new Date().toISOString(),
      producer: "openrouter-adapter",
      strength: "medium"
    });
    await writeJson(path.join(runRoot, "evidence.json"), evidence);

    const claims = await readJson(path.join(runRoot, "claims.json"));
    claims.push({
      claim_id: "claim_openrouter_001",
      run_id: foundation.runId,
      text: "An OpenRouter model-backed runtime call completed and its response artifacts were persisted.",
      status: "supported",
      evidence_ids: ["evidence_openrouter_response", "evidence_openrouter_final_message"],
      limitations: ["This proves model transport and artifact capture, not correctness of the model's substantive answer."],
      created_at: new Date().toISOString(),
      created_by: "openrouter-adapter"
    });
    claims.push({
      claim_id: "claim_openrouter_002",
      run_id: foundation.runId,
      text: "The OpenRouter model's generated plan is correct for the objective.",
      status: "not_tested",
      evidence_ids: [],
      limitations: ["The generated plan still requires independent verification before it can be upgraded."],
      created_at: new Date().toISOString(),
      created_by: "openrouter-adapter"
    });
    await writeJson(path.join(runRoot, "claims.json"), claims);

    const verification = await refreshRunArtifacts({ runRoot, objective, manifest });
    return {
      ...foundation,
      manifest,
      httpStatus,
      response: responseJson,
      finalMessage,
      verification
    };
  }
}
