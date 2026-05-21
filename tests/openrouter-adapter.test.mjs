import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import path from "node:path";
import { spawn } from "node:child_process";
import { rm } from "node:fs/promises";
import { OpenRouterRuntimeAdapter, loadObjective, readJson } from "../packages/core/src/index.mjs";

const repoRoot = process.cwd();

function startFakeOpenRouter({ assertBody } = {}) {
  const requests = [];
  const server = http.createServer(async (request, response) => {
    let body = "";
    for await (const chunk of request) body += chunk;
    const parsed = JSON.parse(body);
    requests.push({ headers: request.headers, body: parsed });
    assertBody?.(parsed);
    response.writeHead(200, { "content-type": "application/json" });
    response.end(JSON.stringify({
      id: "gen_fixture",
      object: "chat.completion",
      created: 1778170000,
      model: parsed.model,
      choices: [
        {
          index: 0,
          finish_reason: "stop",
          message: {
            role: "assistant",
            content: "Hypothesis: parser bug is reproducible. Experiment: run targeted parser tests. Evidence needed: failing and passing logs. Unknowns: exact failing input."
          }
        }
      ],
      usage: {
        prompt_tokens: 42,
        completion_tokens: 24,
        total_tokens: 66
      }
    }));
  });
  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      resolve({
        server,
        requests,
        endpoint: `http://127.0.0.1:${address.port}/api/v1/chat/completions`
      });
    });
  });
}

function closeServer(server) {
  return new Promise((resolve, reject) => {
    server.close((error) => error ? reject(error) : resolve());
  });
}

function runNode(args, options) {
  return new Promise((resolve) => {
    const child = spawn("node", args, options);
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk) => { stdout += chunk; });
    child.stderr.on("data", (chunk) => { stderr += chunk; });
    child.on("close", (status) => resolve({ status, stdout, stderr }));
  });
}

test("OpenRouterRuntimeAdapter captures model response as evidence-backed run", async () => {
  const fake = await startFakeOpenRouter({
    assertBody(body) {
      assert.equal(body.model, "openai/gpt-5.4-mini");
      assert.equal(body.temperature, 0);
    }
  });
  const loaded = await loadObjective(path.join(repoRoot, "examples", "objectives", "code-bugfix.yaml"));
  const adapter = new OpenRouterRuntimeAdapter({
    apiKey: "test-key",
    endpoint: fake.endpoint,
    model: "openai/gpt-5.4-mini"
  });
  const result = await adapter.run({
    objective: loaded.data,
    objectiveRaw: loaded.raw,
    repoRoot,
    runId: "test-openrouter"
  });
  try {
    const manifest = await readJson(path.join(result.runRoot, "manifest.json"));
    const claims = await readJson(path.join(result.runRoot, "claims.json"));
    const evidence = await readJson(path.join(result.runRoot, "evidence.json"));
    const health = await readJson(path.join(result.runRoot, "verifier_report.json"));
    assert.equal(manifest.runtime.kind, "openrouter_model");
    assert.equal(manifest.summary.model_execution, true);
    assert.equal(claims.some((claim) => claim.claim_id === "claim_openrouter_001"), true);
    assert.equal(evidence.some((item) => item.evidence_id === "evidence_openrouter_response"), true);
    assert.equal(health.status, "passed");
    assert.equal(result.verification.evidenceHealth.label, "healthy");
  } finally {
    await closeServer(fake.server);
    await rm(result.runRoot, { recursive: true, force: true });
  }
});

test("OpenRouterRuntimeAdapter requires objective network permission for live endpoints", async () => {
  const loaded = await loadObjective(path.join(repoRoot, "examples", "objectives", "code-bugfix.yaml"));
  const adapter = new OpenRouterRuntimeAdapter({
    apiKey: "test-key",
    endpoint: "https://openrouter.ai/api/v1/chat/completions",
    model: "openai/gpt-5.4-mini",
    fetchImpl: async () => {
      throw new Error("fetch should not be called when objective permissions deny network");
    }
  });

  await assert.rejects(
    adapter.run({
      objective: loaded.data,
      objectiveRaw: loaded.raw,
      repoRoot,
      runId: "test-openrouter-denied"
    }),
    /OpenRouter endpoint denied by objective permissions: network is disabled/
  );
});

test("OpenRouterRuntimeAdapter permits live endpoint when objective allowlists OpenRouter", async () => {
  const loaded = await loadObjective(path.join(repoRoot, "examples", "objectives", "code-bugfix-openrouter-smoke.yaml"));
  const adapter = new OpenRouterRuntimeAdapter({
    apiKey: "test-key",
    endpoint: "https://openrouter.ai/api/v1/chat/completions",
    model: "openai/gpt-5.4-mini",
    fetchImpl: async (endpoint, request) => {
      assert.equal(endpoint, "https://openrouter.ai/api/v1/chat/completions");
      const body = JSON.parse(request.body);
      assert.equal(body.model, "openai/gpt-5.4-mini");
      return {
        status: 200,
        text: async () => JSON.stringify({
          id: "mock_live_permission_gate",
          object: "chat.completion",
          created: 1778170001,
          model: body.model,
          choices: [
            {
              index: 0,
              finish_reason: "stop",
              message: {
                role: "assistant",
                content: "Hypothesis: live endpoint permission is allowlisted. Experiment: mocked transport only. Evidence needed: real live smoke remains manual."
              }
            }
          ],
          usage: { prompt_tokens: 10, completion_tokens: 10, total_tokens: 20 }
        })
      };
    }
  });
  const result = await adapter.run({
    objective: loaded.data,
    objectiveRaw: loaded.raw,
    repoRoot,
    runId: "test-openrouter-live-permission"
  });
  try {
    const manifest = await readJson(path.join(result.runRoot, "manifest.json"));
    assert.equal(manifest.runtime.openrouter_endpoint, "https://openrouter.ai/api/v1/chat/completions");
    assert.equal(manifest.summary.openrouter_http_status, 200);
  } finally {
    await rm(result.runRoot, { recursive: true, force: true });
  }
});

test("arl CLI runs OpenRouter runtime against fake endpoint with trailing flags", async () => {
  const fake = await startFakeOpenRouter({
    assertBody(body) {
      assert.equal(body.model, "openai/gpt-5.4-mini");
      assert.deepEqual(body.reasoning, { effort: "low" });
    }
  });
  let runRoot = null;
  try {
    const cli = path.join(repoRoot, "packages", "cli", "src", "arl.mjs");
    const result = await runNode([
      cli,
      "run",
      "--runtime",
      "openrouter",
      "examples/objectives/code-bugfix.yaml",
      "--model",
      "openai/gpt-5.4-mini",
      "--endpoint",
      fake.endpoint,
      "--reasoning",
      "low"
    ], {
      cwd: repoRoot,
      env: {
        ...process.env,
        OPENROUTER_API_KEY: "test-key"
      }
    });
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /runtime=openrouter_model/);
    const runId = result.stdout.match(/run_id=(.+)/)?.[1]?.trim();
    assert.ok(runId);
    runRoot = path.join(repoRoot, ".arl", "runs", runId);
    const manifest = await readJson(path.join(runRoot, "manifest.json"));
    assert.equal(manifest.summary.reasoning_header_used, true);
  } finally {
    await closeServer(fake.server);
    if (runRoot) await rm(runRoot, { recursive: true, force: true });
  }
});
