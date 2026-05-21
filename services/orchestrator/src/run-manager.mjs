import path from "node:path";
import { spawnSync } from "node:child_process";
import {
  appendJsonl,
  buildReport,
  buildResearchGraph,
  computeEvidenceHealth,
  DryRunRuntimeAdapter,
  ExternalCodexExecAdapter,
  loadObjective,
  locateRuntimeBinary,
  OpenRouterRuntimeAdapter,
  readJson,
  refreshRunArtifacts,
  sha256File,
  validateObjective,
  verifyRun,
  writeJson
} from "../../../packages/core/src/index.mjs";
import { pathExists, walkFiles, writeText } from "../../../packages/core/src/fs-utils.mjs";
import { createAppServerRunSession } from "./appserver-run-session.mjs";

export async function runDryObjective(objectivePath, repoRoot = process.cwd(), { runId = null } = {}) {
  const loaded = await loadObjective(objectivePath);
  const validation = await validateObjective(loaded.data, repoRoot);
  if (!validation.valid) {
    throw new Error(validation.errors.join("\n"));
  }
  const adapter = new DryRunRuntimeAdapter();
  return adapter.run({ objective: loaded.data, objectiveRaw: loaded.raw, repoRoot, ...(runId ? { runId } : {}) });
}

export async function runOpenRouterAgentObjective(
  objectivePath,
  repoRoot = process.cwd(),
  { runId = null, model = undefined, endpoint = undefined, apiKey = undefined, reasoningEffort = null, fetchImpl = undefined } = {}
) {
  const loaded = await loadObjective(objectivePath);
  const validation = await validateObjective(loaded.data, repoRoot);
  if (!validation.valid) {
    throw new Error(validation.errors.join("\n"));
  }

  const adapter = new OpenRouterRuntimeAdapter({ model, endpoint, apiKey, fetchImpl });
  const run = await adapter.run({
    objective: loaded.data,
    objectiveRaw: loaded.raw,
    repoRoot,
    ...(runId ? { runId } : {}),
    reasoningEffort
  });
  const manifestPath = path.join(run.runRoot, "manifest.json");
  const manifest = await readJson(manifestPath);
  manifest.runtime.kind = "openrouter_single_agent";
  manifest.runtime.codex_source = "model_runtime";
  manifest.summary.single_agent = true;
  manifest.summary.agent_count = 1;
  manifest.summary.agent_runtime = "openrouter_model";
  manifest.updated_at = new Date().toISOString();

  const agent = {
    agent_id: "agent_001",
    role: "Research Agent",
    status: "completed",
    runtime: "openrouter_model",
    model: manifest.runtime.openrouter_model,
    output_uri: "artifacts/final-message.md",
    limitations: [
      "This proves a model-backed single-agent transport and artifact loop, not correctness of the model response."
    ]
  };
  await writeJson(path.join(run.runRoot, "artifacts", "agents", "agent_001.json"), agent);

  const evidence = await readJson(path.join(run.runRoot, "evidence.json"));
  const claims = await readJson(path.join(run.runRoot, "claims.json"));
  evidence.push({
    evidence_id: "evidence_single_agent_001",
    run_id: run.runId,
    type: "artifact",
    summary: "Single model-backed research agent artifact was persisted.",
    uri: "artifacts/agents/agent_001.json",
    hash: await sha256File(path.join(run.runRoot, "artifacts", "agents", "agent_001.json")),
    created_at: new Date().toISOString(),
    producer: "openrouter-agent-orchestrator",
    strength: "medium"
  });
  claims.push({
    claim_id: "claim_single_agent_001",
    run_id: run.runId,
    text: "A single model-backed research agent completed and wrote a traceable agent artifact.",
    status: "supported",
    evidence_ids: ["evidence_single_agent_001"],
    limitations: [
      "The agent artifact proves orchestration and persistence, not independent correctness of the generated plan."
    ],
    created_at: new Date().toISOString(),
    created_by: "openrouter-agent-orchestrator"
  });
  await writeJson(manifestPath, manifest);
  await writeJson(path.join(run.runRoot, "evidence.json"), evidence);
  await writeJson(path.join(run.runRoot, "claims.json"), claims);

  const verification = await refreshRunArtifacts({ runRoot: run.runRoot, objective: loaded.data, manifest });
  return { ...run, manifest, agent, verification };
}

export async function runExternalCodexObjective(
  objectivePath,
  repoRoot = process.cwd(),
  { runId = null, prompt = null, timeoutMs = 600000 } = {}
) {
  const loaded = await loadObjective(objectivePath);
  const validation = await validateObjective(loaded.data, repoRoot);
  if (!validation.valid) {
    throw new Error(validation.errors.join("\n"));
  }
  const adapter = new ExternalCodexExecAdapter();
  return adapter.run({
    objective: loaded.data,
    objectiveRaw: loaded.raw,
    repoRoot,
    ...(runId ? { runId } : {}),
    ...(prompt ? { prompt } : {}),
    timeoutMs
  });
}

export async function runAppServerObjective(objectivePath, repoRoot = process.cwd(), { runId = null } = {}) {
  const loaded = await loadObjective(objectivePath);
  const validation = await validateObjective(loaded.data, repoRoot);
  if (!validation.valid) {
    throw new Error(validation.errors.join("\n"));
  }

  const adapter = new DryRunRuntimeAdapter();
  const run = await adapter.run({ objective: loaded.data, objectiveRaw: loaded.raw, repoRoot, ...(runId ? { runId } : {}) });
  const manifestPath = path.join(run.runRoot, "manifest.json");
  const manifest = await readJson(manifestPath);
  manifest.runtime.kind = "app_server_shim";
  manifest.runtime.app_server_protocol_version = "arl-app-server-shim-0.1.0";
  manifest.summary.app_server_streaming = true;
  manifest.summary.codex_execution = false;
  await writeJson(manifestPath, manifest);

  const session = await createAppServerRunSession({
    repoRoot,
    runRoot: run.runRoot,
    runId: run.runId
  });
  try {
    const completed = session.waitForNotification("turn/completed");
    const thread = await session.createThreadForRole("Planner", loaded.data.id);
    await session.startTurn({
      threadId: thread.thread.id,
      role: "Planner",
      input: `Create a typed Autoresearch plan for objective ${loaded.data.id}.`
    });
    await completed;
    await session.drain();
    const eventLog = path.join(run.runRoot, "logs", "appserver-events.jsonl");
    const eventLogHash = await sha256File(eventLog);
    const evidence = await readJson(path.join(run.runRoot, "evidence.json"));
    const claims = await readJson(path.join(run.runRoot, "claims.json"));
    evidence.push({
      evidence_id: "evidence_appserver_001",
      run_id: run.runId,
      type: "log",
      summary: "App-server shim emitted and persisted thread and turn notifications.",
      uri: "logs/appserver-events.jsonl",
      hash: eventLogHash,
      created_at: new Date().toISOString(),
      producer: "arl-codexd-shim",
      strength: "medium"
    });
    claims.push({
      claim_id: "claim_appserver_001",
      run_id: run.runId,
      text: "The app-server shim created a role thread, streamed a turn, and persisted mapped events for this run.",
      status: "supported",
      evidence_ids: ["evidence_appserver_001"],
      limitations: ["This proves the local app-server shim protocol path, not a model-backed Codex turn."],
      created_at: new Date().toISOString(),
      created_by: "app-server-orchestrator"
    });
    await writeJson(path.join(run.runRoot, "evidence.json"), evidence);
    await writeJson(path.join(run.runRoot, "claims.json"), claims);

    const hypotheses = await readJson(path.join(run.runRoot, "artifacts", "hypotheses.json"));
    const experimentPlan = await readJson(path.join(run.runRoot, "artifacts", "experiment_plan.json"));
    const evidenceHealth = await computeEvidenceHealth({ claims, evidence, runRoot: run.runRoot });
    const verifierReport = await verifyRun(run.runRoot);
    const report = buildReport({
      objective: loaded.data,
      manifest,
      hypotheses,
      experimentPlan,
      claims,
      evidence,
      evidenceHealth,
      verifierReport
    });
    await writeText(path.join(run.runRoot, "report.md"), report);
    await writeJson(path.join(run.runRoot, "research_graph.json"), buildResearchGraph({
      objective: loaded.data,
      manifest,
      hypotheses,
      experimentPlan,
      claims,
      evidence
    }));

    const hashes = {};
    for (const file of await walkFiles(run.runRoot)) {
      const relative = path.relative(run.runRoot, file).replaceAll("\\", "/");
      if (relative === "hashes.json") continue;
      if (!(await pathExists(file))) continue;
      hashes[relative] = await sha256File(file);
    }
    await writeJson(path.join(run.runRoot, "hashes.json"), hashes);

    return {
      ...run,
      manifest,
      appServer: {
        thread_id: thread.thread.id,
        notification_count: session.notifications.length
      }
    };
  } finally {
    await session.stop();
  }
}

export async function runBundledCodexObjective(objectivePath, repoRoot = process.cwd(), { runId = null } = {}) {
  const loaded = await loadObjective(objectivePath);
  const validation = await validateObjective(loaded.data, repoRoot);
  if (!validation.valid) {
    throw new Error(validation.errors.join("\n"));
  }

  const adapter = new DryRunRuntimeAdapter();
  const run = await adapter.run({ objective: loaded.data, objectiveRaw: loaded.raw, repoRoot, ...(runId ? { runId } : {}) });
  const runtimeBinary = await locateRuntimeBinary(repoRoot, "arl-codex-exec");
  if (!runtimeBinary) {
    throw new Error("bundled runtime binary missing: arl-codex-exec");
  }
  const smoke = spawnSync(runtimeBinary, ["--arl-runtime-info"], { encoding: "utf8" });
  if (smoke.status !== 0) {
    throw new Error(`bundled runtime smoke failed: ${smoke.stderr || smoke.stdout}`);
  }
  const runtimeInfo = JSON.parse(smoke.stdout);
  await writeJson(path.join(run.runRoot, "logs", "bundled-runtime-info.json"), runtimeInfo);

  const manifestPath = path.join(run.runRoot, "manifest.json");
  const manifest = await readJson(manifestPath);
  manifest.runtime.kind = "bundled_upstream_codex";
  manifest.runtime.codex_source = "bundled_pinned_runtime";
  manifest.runtime.binary = path.relative(repoRoot, runtimeBinary).replaceAll("\\", "/");
  manifest.summary.bundled_runtime_smoke = true;
  manifest.summary.codex_execution = false;
  await writeJson(manifestPath, manifest);

  await appendJsonl(path.join(run.runRoot, "events.jsonl"), {
    event_id: `event_bundled_${Date.now()}`,
    run_id: run.runId,
    sequence: -1,
    timestamp: new Date().toISOString(),
    type: "runtime.bundled_codex_checked",
    producer: "arl-orchestrator",
    payload: { binary: manifest.runtime.binary, runtime_name: runtimeInfo.runtime_name }
  });

  const infoHash = await sha256File(path.join(run.runRoot, "logs", "bundled-runtime-info.json"));
  const evidence = await readJson(path.join(run.runRoot, "evidence.json"));
  const claims = await readJson(path.join(run.runRoot, "claims.json"));
  evidence.push({
    evidence_id: "evidence_bundled_runtime_001",
    run_id: run.runId,
    type: "log",
    summary: "Bundled pinned ARL Codex exec binary exposed runtime metadata locally.",
    uri: "logs/bundled-runtime-info.json",
    hash: infoHash,
    created_at: new Date().toISOString(),
    producer: "arl-codex-exec",
    strength: "medium"
  });
  claims.push({
    claim_id: "claim_bundled_runtime_001",
    run_id: run.runId,
    text: "The bundled pinned ARL Codex exec runtime binary is present and returns ARL runtime metadata.",
    status: "supported",
    evidence_ids: ["evidence_bundled_runtime_001"],
    limitations: ["This is a local runtime smoke, not a model-backed Codex execution."],
    created_at: new Date().toISOString(),
    created_by: "runtime-manager"
  });
  await writeJson(path.join(run.runRoot, "evidence.json"), evidence);
  await writeJson(path.join(run.runRoot, "claims.json"), claims);

  const verification = await refreshRunArtifacts({ runRoot: run.runRoot, objective: loaded.data, manifest });
  return { ...run, manifest, runtimeInfo, verification };
}

export async function runArlCodexdObjective(objectivePath, repoRoot = process.cwd(), { runId = null } = {}) {
  const result = await runAppServerObjective(objectivePath, repoRoot, { runId });
  const loaded = await loadObjective(objectivePath);
  const manifestPath = path.join(result.runRoot, "manifest.json");
  const manifest = await readJson(manifestPath);
  manifest.runtime.kind = "arl_codexd";
  manifest.runtime.codex_source = "forked_runtime_shim";
  manifest.summary.arl_codexd_runtime = true;
  await writeJson(manifestPath, manifest);
  const verification = await refreshRunArtifacts({ runRoot: result.runRoot, objective: loaded.data, manifest });
  return { ...result, manifest, verification };
}
