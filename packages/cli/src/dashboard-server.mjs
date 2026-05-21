import http from "node:http";
import path from "node:path";
import { readFile, readdir } from "node:fs/promises";
import {
  appendJsonl,
  checkPreflight,
  computeEvidenceHealth,
  isPathInside,
  loadObjective,
  locateRuntimeBinary,
  OpenRouterRuntimeAdapter,
  pathExists,
  promoteTool,
  proposeTool,
  readJson,
  readText,
  refreshRunArtifacts,
  registerPromptTemplate,
  sha256File,
  evaluatePromptRun,
  generateRunId,
  validateDomainPack,
  validateObjective
} from "../../core/src/index.mjs";
import { ensureDir, walkFiles, writeJson, writeText } from "../../core/src/fs-utils.mjs";
import {
  runDryObjective,
  runAppServerObjective,
  runArlCodexdObjective,
  runBundledCodexObjective,
  runExternalCodexObjective,
  runOpenRouterAgentObjective
} from "../../../services/orchestrator/src/run-manager.mjs";
import { startFreeformAgentPrompt } from "../../../services/orchestrator/src/freeform-agent-runner.mjs";
import { runMultiAgentFixture } from "../../../services/orchestrator/src/multi-agent-runner.mjs";
import {
  listApprovalRequests,
  queueApprovalRequest,
  respondApprovalRequest
} from "../../../services/orchestrator/src/approval-store.mjs";

const CONTENT_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".csv": "text/csv; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".md": "text/markdown; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png"
};

function json(response, status, body) {
  response.writeHead(status, { "content-type": "application/json; charset=utf-8" });
  response.end(JSON.stringify(body, null, 2));
}

async function maybeReadJson(filePath, fallback) {
  if (!(await pathExists(filePath))) return fallback;
  return readJson(filePath);
}

async function maybeReadJsonl(filePath) {
  if (!(await pathExists(filePath))) return [];
  const text = await readText(filePath);
  return text
    .split(/\r?\n/)
    .filter((line) => line.trim().length > 0)
    .map((line) => JSON.parse(line));
}

async function readBody(request) {
  let body = "";
  for await (const chunk of request) body += chunk;
  return body ? JSON.parse(body) : {};
}

async function readObjectives(repoRoot) {
  const roots = [
    path.join(repoRoot, "examples", "objectives"),
    path.join(repoRoot, ".arl", "objectives")
  ];
  const objectives = [];
  for (const root of roots) {
    if (!(await pathExists(root))) continue;
    for (const name of await readdir(root)) {
      if (!name.endsWith(".yaml") && !name.endsWith(".yml") && !name.endsWith(".json")) continue;
      const objectivePath = path.join(root, name);
      try {
        const loaded = await loadObjective(objectivePath);
        objectives.push({
          id: loaded.data.id,
          title: loaded.data.title,
          domain: loaded.data.domain,
          risk_level: loaded.data.risk_level,
          path: path.relative(repoRoot, objectivePath).replaceAll("\\", "/")
        });
      } catch {
        objectives.push({
          id: name,
          title: `${name} (invalid)`,
          domain: "unknown",
          risk_level: "unknown",
          path: path.relative(repoRoot, objectivePath).replaceAll("\\", "/")
        });
      }
    }
  }
  return objectives;
}

function objectiveId(value) {
  const id = String(value ?? "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, "-")
    .replace(/^-+|-+$/g, "");
  if (!id) throw new Error("objective id is required");
  return id;
}

function yamlString(value) {
  return String(value ?? "").replaceAll("\r", " ").replaceAll("\n", " ").trim();
}

function listFromBody(value, fallback) {
  const items = Array.isArray(value)
    ? value
    : String(value ?? "")
      .split(/[,\n]/)
      .map((item) => item.trim());
  const filtered = items.map(yamlString).filter(Boolean);
  return filtered.length > 0 ? filtered : fallback;
}

function boundedNumber(value, fallback, min) {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= min ? parsed : fallback;
}

function yamlList(values, indent = 2) {
  const prefix = " ".repeat(indent);
  return values.map((item) => `${prefix}- ${yamlString(item)}`).join("\n");
}

async function createDashboardObjective(repoRoot, body) {
  const id = objectiveId(body.id ?? body.title);
  const objectiveRoot = path.join(repoRoot, ".arl", "objectives");
  const objectivePath = path.join(objectiveRoot, `${id}.yaml`);
  if (!isPathInside(objectiveRoot, objectivePath)) {
    throw new Error(`objective path escapes objective root: ${id}`);
  }
  if (await pathExists(objectivePath)) {
    throw new Error(`objective already exists: ${id}`);
  }
  const domain = yamlString(body.domain ?? "code") || "code";
  const riskLevel = yamlString(body.risk_level ?? "low") || "low";
  const title = yamlString(body.title ?? id) || id;
  const goal = yamlString(body.goal ?? title) || title;
  const maxMinutes = boundedNumber(body.max_minutes ?? body.budgets?.max_minutes, 30, 1);
  const maxAgentTurns = boundedNumber(body.max_agent_turns ?? body.budgets?.max_agent_turns, 8, 1);
  const maxToolCalls = boundedNumber(body.max_tool_calls ?? body.budgets?.max_tool_calls, 80, 0);
  const maxCost = boundedNumber(body.max_estimated_cost_usd ?? body.budgets?.max_estimated_cost_usd, 5, 0);
  const requiredOutputs = listFromBody(body.required_outputs, [
    "hypotheses.json",
    "experiment_plan.json",
    "claims.json",
    "evidence.json",
    "report.md"
  ]);
  const allowedCommands = listFromBody(body.allowed_commands ?? body.permissions?.commands?.allow, [
    "node",
    "npm",
    "python",
    "pytest",
    "git"
  ]);
  const deniedCommands = listFromBody(body.denied_commands ?? body.permissions?.commands?.deny, [
    "rm -rf",
    "format",
    "del /s /q",
    "powershell Invoke-WebRequest",
    "danger-full-access",
    "--yolo"
  ]);
  const objectiveYaml = `id: ${id}
title: ${title}
goal: ${goal}
domain: ${domain}
risk_level: ${riskLevel}
created_at: ${new Date().toISOString()}
version: 0.1.0
runtime:
  mode: dry_run
  codex_runtime: none
  sandbox: workspace-write
  network: none
  approval_policy: never
success_metrics:
  - id: evidence-linked-report
    description: Evidence-linked report is produced.
    measurement: verifier status
    target: verifier != failed
budgets:
  max_minutes: ${maxMinutes}
  max_agent_turns: ${maxAgentTurns}
  max_tool_calls: ${maxToolCalls}
  max_estimated_cost_usd: ${maxCost}
permissions:
  filesystem:
    read_roots:
      - ./workspace
    write_roots:
      - ./.arl/runs/{run_id}/workspace
    forbidden_roots:
      - ~/.ssh
      - ~/.aws
      - ~/.codex
  network:
    mode: none
    allowlist: []
  commands:
    allow:
${yamlList(allowedCommands, 6)}
    deny:
${yamlList(deniedCommands, 6)}
  secrets:
    mode: none
    allowed_names: []
  mcp:
    enabled: false
    allowed_servers: []
    require_approval: true
  tools:
    allow: []
    deny: []
    require_manifests: true
required_outputs:
${yamlList(requiredOutputs, 2)}
forbidden_actions:
  - place live trades
  - modify files outside workspace
  - use danger-full-access
forbidden_claims:
  - guaranteed profit
  - fully proven without tests
metadata: {}
`;
  await ensureDir(objectiveRoot);
  await writeText(objectivePath, objectiveYaml);
  const loaded = await loadObjective(objectivePath);
  const validation = await validateObjective(loaded.data, repoRoot);
  if (!validation.valid) {
    throw new Error(validation.errors.join("\n"));
  }
  return {
    id: loaded.data.id,
    title: loaded.data.title,
    domain: loaded.data.domain,
    risk_level: loaded.data.risk_level,
    path: path.relative(repoRoot, objectivePath).replaceAll("\\", "/")
  };
}

async function loadRunDetail(repoRoot, runId) {
  const runsRoot = path.join(repoRoot, ".arl", "runs");
  const runRoot = path.join(runsRoot, runId);
  if (!isPathInside(runsRoot, runRoot)) {
    throw new Error(`run id escapes run root: ${runId}`);
  }

  const manifest = await maybeReadJson(path.join(runRoot, "manifest.json"), null);
  const claims = await maybeReadJson(path.join(runRoot, "claims.json"), []);
  const evidence = await maybeReadJson(path.join(runRoot, "evidence.json"), []);
  const verifier = await maybeReadJson(path.join(runRoot, "verifier_report.json"), null);
  const appserverEvents = await maybeReadJsonl(path.join(runRoot, "logs", "appserver-events.jsonl"));
  const multiAgentPlan = await maybeReadJson(path.join(runRoot, "artifacts", "multi_agent_plan.json"), null);
  const evidenceHealth = claims.length > 0 || evidence.length > 0
    ? await computeEvidenceHealth({ claims, evidence, runRoot })
    : { label: "unknown", unsupported_claims: 0, unknown_claims: 0 };

  let objective = { id: manifest?.objective_id ?? runId, title: manifest?.objective_id ?? runId };
  const objectivePath = path.join(runRoot, "objective.yaml");
  if (await pathExists(objectivePath)) {
    try {
      objective = (await loadObjective(objectivePath)).data;
    } catch {
      objective = { ...objective, title: `${objective.id} (objective parse failed)` };
    }
  }

  return {
    run_id: runId,
    objective,
    objective_title: objective.title ?? objective.id ?? runId,
    manifest,
    claims,
    evidence,
    appserver_events: appserverEvents,
    agent_threads: multiAgentPlan?.agents ?? [],
    multi_agent_plan: multiAgentPlan,
    evidence_health: evidenceHealth,
    verifier
  };
}

async function readRunEvents(repoRoot, runId) {
  const runsRoot = path.join(repoRoot, ".arl", "runs");
  const runRoot = path.join(runsRoot, runId);
  if (!isPathInside(runsRoot, runRoot)) {
    throw new Error(`run id escapes run root: ${runId}`);
  }
  return [
    ...(await maybeReadJsonl(path.join(runRoot, "logs", "appserver-events.jsonl"))),
    ...(await maybeReadJsonl(path.join(runRoot, "events.jsonl")))
  ].sort((a, b) => (a.sequence ?? 0) - (b.sequence ?? 0));
}

function eventKey(event, index) {
  return event.event_id ?? `${event.type ?? "event"}:${event.sequence ?? index}:${event.timestamp ?? ""}`;
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function streamRunEvents(repoRoot, runId, response, activeRun = null) {
  await readRunEvents(repoRoot, runId);
  response.writeHead(200, {
    "content-type": "text/event-stream; charset=utf-8",
    "cache-control": "no-cache, no-transform",
    "connection": "keep-alive",
    "x-accel-buffering": "no"
  });
  response.flushHeaders?.();

  const emitted = new Set();
  function writeEvent(eventName, payload) {
    if (response.destroyed) return;
    response.write(`event: ${eventName}\n`);
    response.write(`data: ${JSON.stringify(payload)}\n\n`);
  }

  async function emitAvailableEvents() {
    const events = await readRunEvents(repoRoot, runId);
    for (let index = 0; index < events.length; index += 1) {
      const event = events[index];
      const key = eventKey(event, index);
      if (emitted.has(key)) continue;
      emitted.add(key);
      writeEvent("arl-event", event);
    }
  }

  await emitAvailableEvents();
  let closed = false;
  const listener = (event) => {
    const key = eventKey(event, emitted.size);
    if (emitted.has(key)) return;
    emitted.add(key);
    writeEvent("arl-event", event);
  };
  const heartbeat = setInterval(() => {
    if (!response.destroyed) response.write(": ping\n\n");
  }, 15000);
  heartbeat.unref?.();

  try {
    if (activeRun && !activeRun.done) {
      activeRun.listeners?.add(listener);
      await new Promise((resolve) => {
        const cleanup = () => {
          if (closed) return;
          closed = true;
          activeRun.listeners?.delete(listener);
          resolve();
        };
        response.once("close", cleanup);
        activeRun.promise?.then(cleanup, cleanup);
      });
    } else {
      while (activeRun && !activeRun.done && !response.destroyed) {
        await sleep(100);
        await emitAvailableEvents();
      }
    }
  } finally {
    clearInterval(heartbeat);
    activeRun?.listeners?.delete(listener);
  }
  if (!response.destroyed) await emitAvailableEvents();
  if (activeRun?.error && !response.destroyed) {
    writeEvent("arl-stream-error", { run_id: runId, error: activeRun.error });
  }
  if (response.destroyed) return;
  writeEvent("arl-stream-end", {
    run_id: runId,
    events: emitted.size,
    status: activeRun?.status ?? (activeRun?.error ? "failed" : "completed")
  });
  response.end();
}

export async function readDashboardRuns(repoRoot) {
  const runsRoot = path.join(repoRoot, ".arl", "runs");
  if (!(await pathExists(runsRoot))) {
    return [];
  }
  const runIds = (await readdir(runsRoot)).sort().reverse();
  const runs = [];
  for (const runId of runIds) {
    try {
      const detail = await loadRunDetail(repoRoot, runId);
      runs.push({
        run_id: detail.run_id,
        objective_title: detail.objective_title,
        status: detail.manifest?.status ?? "unknown",
        created_at: detail.manifest?.created_at ?? null,
        runtime_kind: detail.manifest?.runtime?.kind ?? "unknown",
        evidence_health: detail.evidence_health.label,
        unknown_claims: detail.evidence_health.unknown_claims ?? 0
      });
    } catch {
      runs.push({
        run_id: runId,
        objective_title: runId,
        status: "unreadable",
        created_at: null,
        runtime_kind: "unknown",
        evidence_health: "invalid",
        unknown_claims: 0
      });
    }
  }
  return runs;
}

async function listRunArtifacts(repoRoot, runId) {
  const runsRoot = path.join(repoRoot, ".arl", "runs");
  const runRoot = path.join(runsRoot, runId);
  if (!isPathInside(runsRoot, runRoot)) {
    return [];
  }
  const artifactRoots = [
    path.join(runRoot, "artifacts"),
    path.join(runRoot, "workspace", "artifacts")
  ];
  const files = [];
  for (const artifactRoot of artifactRoots) {
    if (await pathExists(artifactRoot)) {
      files.push(...await walkFiles(artifactRoot));
    }
  }
  return files.map((file) => ({
    path: path.relative(runRoot, file).replaceAll("\\", "/")
  })).sort((a, b) => a.path.localeCompare(b.path));
}

const DOMAIN_PACKS = ["code", "ml", "quant", "security", "business", "rl", "simulation"];

async function readRuntimeStatus(repoRoot) {
  const execBinary = await locateRuntimeBinary(repoRoot, "arl-codex-exec");
  const daemonBinary = await locateRuntimeBinary(repoRoot, "arl-codexd");
  const installedPath = path.join(repoRoot, ".arl", "runtime", "installed.json");
  const pinnedPath = path.join(repoRoot, ".arl", "runtime", "pinned.json");
  return {
    upstream_codex_commit: "163eac9306e86b38c5ab3986eefd5fd3be616b06",
    arl_patchset: "0.1.0",
    modes: ["external_codex_cli", "dry_run", "app_server_shim", "bundled_upstream_codex", "arl_codexd", "multi_agent_shim", "openrouter_model", "openrouter_single_agent"],
    binaries: {
      arl_codex_exec: {
        path: execBinary ? path.relative(repoRoot, execBinary).replaceAll("\\", "/") : null,
        present: Boolean(execBinary)
      },
      arl_codexd: {
        path: daemonBinary ? path.relative(repoRoot, daemonBinary).replaceAll("\\", "/") : null,
        present: Boolean(daemonBinary)
      }
    },
    installed: await maybeReadJson(installedPath, null),
    pinned: await maybeReadJson(pinnedPath, null)
  };
}

async function readDomainPackSummaries(repoRoot) {
  const packs = [];
  for (const domain of DOMAIN_PACKS) {
    const result = await validateDomainPack(repoRoot, domain);
    packs.push({
      domain,
      valid: result.valid,
      errors: result.errors,
      capabilities: result.pack.capabilities ?? [],
      verifier_rules: result.pack.verifier_rules ?? [],
      network_mode: result.pack.default_permissions?.network?.mode ?? "unknown"
    });
  }
  return packs;
}

async function readRegistryJsonFiles(root) {
  if (!(await pathExists(root))) return [];
  const files = await walkFiles(root);
  const records = [];
  for (const file of files.filter((item) => item.endsWith(".json"))) {
    records.push({
      path: path.relative(root, file).replaceAll("\\", "/"),
      record: await readJson(file)
    });
  }
  return records.sort((a, b) => a.path.localeCompare(b.path));
}

async function readToolForgeSummary(repoRoot) {
  const tools = await readRegistryJsonFiles(path.join(repoRoot, ".arl", "tools"));
  return {
    tools: tools.map(({ path: toolPath, record }) => ({
      path: toolPath,
      tool_id: record.tool_id,
      name: record.name,
      status: record.status ?? "unknown",
      verifier_approved: record.verifier_approved === true,
      tests: Array.isArray(record.tests) ? record.tests.length : 0
    }))
  };
}

function defaultPermissionManifest() {
  return {
    filesystem: { read_roots: [], write_roots: [], forbidden_roots: ["~/.ssh", "~/.aws", "~/.codex"] },
    network: { mode: "none", allowlist: [] },
    commands: { allow: [], deny: ["danger-full-access", "--yolo"] },
    secrets: { mode: "none", allowed_names: [] },
    mcp: { enabled: false, allowed_servers: [], require_approval: true },
    tools: { allow: [], deny: [], require_manifests: true }
  };
}

async function proposeDashboardTool(repoRoot, body) {
  const tool = {
    tool_id: body.tool_id,
    name: body.name ?? body.tool_id,
    input_schema: body.input_schema ?? {},
    output_schema: body.output_schema ?? {},
    permission_manifest: body.permission_manifest ?? defaultPermissionManifest(),
    tests: body.tests ?? [],
    docs: body.docs ?? "",
    verifier_approved: body.verifier_approved === true
  };
  return proposeTool({ registryRoot: path.join(repoRoot, ".arl", "tools"), tool });
}

async function promoteDashboardTool(repoRoot, body) {
  return promoteTool({ registryRoot: path.join(repoRoot, ".arl", "tools"), toolId: body.tool_id });
}

async function readPromptRegistrySummary(repoRoot) {
  const prompts = await readRegistryJsonFiles(path.join(repoRoot, ".arl", "prompts"));
  return {
    prompts: prompts.map(({ path: promptPath, record }) => ({
      path: promptPath,
      prompt_id: record.prompt_id,
      version: record.version,
      role: record.role,
      hash: record.hash,
      immutable: record.immutable === true
    }))
  };
}

async function registerDashboardPrompt(repoRoot, body) {
  return registerPromptTemplate({
    registryRoot: path.join(repoRoot, ".arl", "prompts"),
    promptId: body.prompt_id,
    version: body.version,
    role: body.role,
    template: body.template
  });
}

async function readRunArtifact(repoRoot, runId, artifactPath) {
  const runsRoot = path.join(repoRoot, ".arl", "runs");
  const runRoot = path.join(runsRoot, runId);
  const target = resolveRunArtifactPath({ runsRoot, runRoot, artifactPath });
  if (!(await pathExists(target))) {
    throw new Error(`artifact not found: ${artifactPath}`);
  }
  const statPath = path.relative(runRoot, target).replaceAll("\\", "/");
  return {
    path: statPath,
    content: await readText(target)
  };
}

function resolveRunArtifactPath({ runsRoot, runRoot, artifactPath }) {
  const normalizedArtifactPath = String(artifactPath ?? "");
  const target = path.join(runRoot, normalizedArtifactPath);
  const allowedRoots = [
    path.join(runRoot, "artifacts"),
    path.join(runRoot, "workspace", "artifacts")
  ];
  const insideAllowedArtifactRoot = allowedRoots.some((root) => isPathInside(root, target));
  if (!isPathInside(runsRoot, runRoot) || !insideAllowedArtifactRoot) {
    throw new Error(`artifact path escapes run artifacts: ${artifactPath}`);
  }
  return target;
}

async function serveRunArtifactRaw(repoRoot, runId, artifactPath, response) {
  const runsRoot = path.join(repoRoot, ".arl", "runs");
  const runRoot = path.join(runsRoot, runId);
  const target = resolveRunArtifactPath({ runsRoot, runRoot, artifactPath });
  if (!(await pathExists(target))) {
    throw new Error(`artifact not found: ${artifactPath}`);
  }
  const ext = path.extname(target);
  response.writeHead(200, { "content-type": CONTENT_TYPES[ext] ?? "application/octet-stream" });
  response.end(await readFile(target));
}

async function nextEventSequence(runRoot) {
  const eventsPath = path.join(runRoot, "events.jsonl");
  if (!(await pathExists(eventsPath))) return 0;
  const lines = (await readText(eventsPath)).split(/\r?\n/).filter((line) => line.trim().length > 0);
  let max = -1;
  for (const line of lines) {
    try {
      const event = JSON.parse(line);
      if (Number.isInteger(event.sequence) && event.sequence > max) max = event.sequence;
    } catch {
      continue;
    }
  }
  return max + 1;
}

async function appendDashboardAgentTurn(repoRoot, runId, body) {
  const runsRoot = path.join(repoRoot, ".arl", "runs");
  const runRoot = path.join(runsRoot, runId);
  if (!isPathInside(runsRoot, runRoot) || !(await pathExists(path.join(runRoot, "manifest.json")))) {
    throw new Error(`run not found: ${runId}`);
  }
  const role = String(body.role ?? "Reviewer").trim() || "Reviewer";
  const input = String(body.input ?? "").trim();
  if (!input) throw new Error("agent turn input is required");

  const now = new Date().toISOString();
  const turnId = `dashboard_turn_${Date.now()}`;
  const artifactRelative = `artifacts/agent_steering/${turnId}.json`;
  const artifactPath = path.join(runRoot, artifactRelative);
  const artifact = {
    turn_id: turnId,
    run_id: runId,
    role,
    input,
    output: `Local dashboard steering recorded for ${role}.`,
    created_at: now,
    model_execution: false
  };
  await writeJson(artifactPath, artifact);

  await appendJsonl(path.join(runRoot, "logs", "agent-steering.jsonl"), artifact);
  const sequence = await nextEventSequence(runRoot);
  await appendJsonl(path.join(runRoot, "events.jsonl"), {
    event_id: `event_${turnId}`,
    run_id: runId,
    sequence,
    timestamp: now,
    type: "dashboard.agent_turn_recorded",
    producer: "arl-dashboard",
    payload: { turn_id: turnId, role, artifact: artifactRelative }
  });

  const artifactHash = await sha256File(artifactPath);
  const evidence = await readJson(path.join(runRoot, "evidence.json"));
  const claims = await readJson(path.join(runRoot, "claims.json"));
  const evidenceId = `evidence_${turnId}`;
  const claimId = `claim_${turnId}`;
  evidence.push({
    evidence_id: evidenceId,
    run_id: runId,
    type: "artifact",
    summary: `Dashboard steered ${role} turn was persisted as a typed local artifact.`,
    uri: artifactRelative,
    hash: artifactHash,
    created_at: now,
    producer: "arl-dashboard",
    strength: "medium"
  });
  claims.push({
    claim_id: claimId,
    run_id: runId,
    text: `A dashboard-steered ${role} turn was recorded and linked to evidence.`,
    status: "supported",
    evidence_ids: [evidenceId],
    limitations: ["This is a local steering record, not a model-backed agent turn."],
    created_at: now,
    created_by: "dashboard"
  });
  await writeJson(path.join(runRoot, "evidence.json"), evidence);
  await writeJson(path.join(runRoot, "claims.json"), claims);

  const objective = (await loadObjective(path.join(runRoot, "objective.yaml"))).data;
  const manifest = await readJson(path.join(runRoot, "manifest.json"));
  manifest.summary.dashboard_steering = true;
  manifest.updated_at = now;
  await writeJson(path.join(runRoot, "manifest.json"), manifest);
  await refreshRunArtifacts({ runRoot, objective, manifest });
  return loadRunDetail(repoRoot, runId);
}

async function startDashboardRun(repoRoot, body) {
  const objectivePath = body.objective_path ?? "examples/objectives/code-bugfix.yaml";
  const absoluteObjectivePath = path.resolve(repoRoot, objectivePath);
  if (!isPathInside(repoRoot, absoluteObjectivePath)) {
    throw new Error(`objective path escapes workspace: ${objectivePath}`);
  }
  const runtime = body.runtime ?? "dry_run";
  let result;
  if (runtime === "dry_run") {
    result = await runDryObjective(absoluteObjectivePath, repoRoot, { runId: body.run_id ?? null });
  } else if (runtime === "app_server_shim") {
    result = await runAppServerObjective(absoluteObjectivePath, repoRoot, { runId: body.run_id ?? null });
  } else if (runtime === "bundled_codex" || runtime === "bundled-codex") {
    result = await runBundledCodexObjective(absoluteObjectivePath, repoRoot, { runId: body.run_id ?? null });
  } else if (runtime === "arl_codexd" || runtime === "arl-codexd") {
    result = await runArlCodexdObjective(absoluteObjectivePath, repoRoot, { runId: body.run_id ?? null });
  } else if (runtime === "multi_agent_shim") {
    result = await runMultiAgentFixture(absoluteObjectivePath, repoRoot, { runId: body.run_id ?? null });
  } else if (runtime === "external_codex_cli" || runtime === "external-codex") {
    result = await runExternalCodexObjective(absoluteObjectivePath, repoRoot, { runId: body.run_id ?? null });
  } else if (runtime === "openrouter_model" || runtime === "openrouter") {
    const loaded = await loadObjective(absoluteObjectivePath);
    const validation = await validateObjective(loaded.data, repoRoot);
    if (!validation.valid) {
      throw new Error(validation.errors.join("\n"));
    }
    const adapter = new OpenRouterRuntimeAdapter({
      model: body.model || undefined,
      endpoint: body.endpoint || undefined
    });
    result = await adapter.run({
      objective: loaded.data,
      objectiveRaw: loaded.raw,
      repoRoot,
      ...(body.run_id ? { runId: body.run_id } : {}),
      reasoningEffort: body.reasoning || null
    });
  } else if (runtime === "openrouter_single_agent" || runtime === "openrouter-agent" || runtime === "openrouter_agent") {
    result = await runOpenRouterAgentObjective(absoluteObjectivePath, repoRoot, {
      runId: body.run_id ?? null,
      model: body.model || undefined,
      endpoint: body.endpoint || undefined,
      reasoningEffort: body.reasoning || null
    });
  } else {
    throw new Error(`unsupported dashboard runtime: ${runtime}`);
  }
  return loadRunDetail(repoRoot, result.runId);
}

async function startDashboardLiveRun(repoRoot, body, activeRuns) {
  const objectivePath = body.objective_path ?? "examples/objectives/code-bugfix.yaml";
  const absoluteObjectivePath = path.resolve(repoRoot, objectivePath);
  if (!isPathInside(repoRoot, absoluteObjectivePath)) {
    throw new Error(`objective path escapes workspace: ${objectivePath}`);
  }
  const loaded = await loadObjective(absoluteObjectivePath);
  const validation = await validateObjective(loaded.data, repoRoot);
  if (!validation.valid) {
    throw new Error(validation.errors.join("\n"));
  }
  const runtime = body.runtime ?? "dry_run";
  const liveRuntimes = new Set([
    "dry_run",
    "app_server_shim",
    "bundled_codex",
    "bundled-codex",
    "arl_codexd",
    "arl-codexd",
    "multi_agent_shim",
    "external_codex_cli",
    "external-codex",
    "openrouter",
    "openrouter_model",
    "openrouter_single_agent",
    "openrouter-agent",
    "openrouter_agent"
  ]);
  if (!liveRuntimes.has(runtime)) {
    throw new Error(`unsupported live dashboard runtime: ${runtime}`);
  }

  const runId = generateRunId(loaded.data);
  const activeRun = {
    run_id: runId,
    runtime,
    started_at: new Date().toISOString(),
    done: false,
    error: null,
    detail: null
  };
  activeRuns.set(runId, activeRun);

  activeRun.promise = (async () => {
    try {
      activeRun.detail = await startDashboardRun(repoRoot, { ...body, run_id: runId });
    } catch (error) {
      activeRun.error = error.message;
    } finally {
      activeRun.done = true;
      activeRun.finished_at = new Date().toISOString();
      const cleanup = setTimeout(() => activeRuns.delete(runId), 300000);
      cleanup.unref?.();
    }
  })();

  return {
    run_id: runId,
    status: "running",
    runtime
  };
}

function publishActiveRunEvent(activeRun, event) {
  for (const listener of activeRun.listeners ?? []) {
    try {
      listener(event);
    } catch {
      // UI streams are observational and should not affect the run.
    }
  }
}

async function startDashboardAgentPromptRun(repoRoot, body, activeRuns, { agentAdapter = null } = {}) {
  const prompt = String(body.prompt ?? "").trim();
  if (!prompt) throw new Error("prompt is required");
  const timeoutMs = Number.isFinite(Number(body.timeout_ms)) ? Number(body.timeout_ms) : 600000;
  const activeRun = {
    run_id: null,
    runtime: "external_codex_cli",
    status: "running",
    started_at: new Date().toISOString(),
    done: false,
    error: null,
    detail: null,
    listeners: new Set(),
    cancel: null,
    promise: null
  };
  const started = await startFreeformAgentPrompt(prompt, repoRoot, {
    timeoutMs,
    ...(agentAdapter ? { adapter: agentAdapter } : {}),
    onEvent: (event) => publishActiveRunEvent(activeRun, event)
  });
  activeRun.run_id = started.runId;
  activeRun.cancel = started.cancel;
  activeRun.promise = started.promise
    .then(async (result) => {
      activeRun.status = result?.cancelled ? "cancelled" : result?.exitCode === 0 ? "completed" : "failed";
      activeRun.detail = await loadRunDetail(repoRoot, started.runId);
      return activeRun.detail;
    })
    .catch((error) => {
      activeRun.error = error.message;
      activeRun.status = "failed";
      return null;
    })
    .finally(() => {
      activeRun.done = true;
      activeRun.finished_at = new Date().toISOString();
      const cleanup = setTimeout(() => activeRuns.delete(started.runId), 300000);
      cleanup.unref?.();
    });
  activeRuns.set(started.runId, activeRun);
  return {
    run_id: started.runId,
    status: "running",
    runtime: "external_codex_cli",
    objective_path: started.objectivePath
  };
}

async function stopDashboardRun(repoRoot, runId, activeRuns, body = {}) {
  const activeRun = activeRuns.get(runId);
  const reason = String(body.reason ?? "stopped from dashboard").trim() || "stopped from dashboard";
  if (activeRun && !activeRun.done) {
    activeRun.cancel?.(reason);
    return {
      run_id: runId,
      status: "cancelling",
      runtime: activeRun.runtime
    };
  }
  const runsRoot = path.join(repoRoot, ".arl", "runs");
  const runRoot = path.join(runsRoot, runId);
  const manifestPath = path.join(runRoot, "manifest.json");
  if (!isPathInside(runsRoot, runRoot) || !(await pathExists(manifestPath))) {
    throw new Error(`run not found: ${runId}`);
  }
  const manifest = await readJson(manifestPath);
  manifest.status = "cancelled";
  manifest.updated_at = new Date().toISOString();
  manifest.cancellation = { reason, cancelled_at: manifest.updated_at };
  await writeJson(manifestPath, manifest);
  await appendJsonl(path.join(runRoot, "events.jsonl"), {
    event_id: `event_cancel_${Date.now()}`,
    run_id: runId,
    sequence: await nextEventSequence(runRoot),
    timestamp: manifest.updated_at,
    type: "run.cancelled",
    producer: "arl-dashboard",
    payload: { reason }
  });
  return {
    run_id: runId,
    status: "cancelled",
    runtime: manifest.runtime?.kind ?? "unknown"
  };
}

async function serveStatic(repoRoot, requestPath, response) {
  const uiRoot = path.join(repoRoot, "packages", "ui-autoresearch");
  const relative = requestPath === "/" ? "index.html" : decodeURIComponent(requestPath.slice(1));
  const target = path.join(uiRoot, relative);
  if (!isPathInside(uiRoot, target) || !(await pathExists(target))) {
    response.writeHead(404, { "content-type": "text/plain; charset=utf-8" });
    response.end("not found");
    return;
  }
  const ext = path.extname(target);
  response.writeHead(200, { "content-type": CONTENT_TYPES[ext] ?? "application/octet-stream" });
  response.end(await readFile(target));
}

export function createDashboardServer({ repoRoot, agentAdapter = null } = {}) {
  const activeRuns = new Map();
  return http.createServer(async (request, response) => {
    try {
      const url = new URL(request.url ?? "/", "http://127.0.0.1");
      if (url.pathname === "/api/health") {
        json(response, 200, { ok: true, mode: "local-dashboard" });
        return;
      }
      if (url.pathname === "/api/objectives") {
        if (request.method === "POST") {
          json(response, 200, { objective: await createDashboardObjective(repoRoot, await readBody(request)) });
          return;
        }
        json(response, 200, { objectives: await readObjectives(repoRoot) });
        return;
      }
      if (url.pathname === "/api/approvals") {
        if (request.method === "POST") {
          json(response, 200, { approval: await queueApprovalRequest(repoRoot, await readBody(request)) });
          return;
        }
        json(response, 200, { approvals: await listApprovalRequests(repoRoot) });
        return;
      }
      if (url.pathname === "/api/approvals/respond" && request.method === "POST") {
        const body = await readBody(request);
        json(response, 200, {
          approval: await respondApprovalRequest(repoRoot, body.approval_id, body.decision, body.reason ?? "")
        });
        return;
      }
      if (url.pathname === "/api/runtime") {
        json(response, 200, { runtime: await readRuntimeStatus(repoRoot) });
        return;
      }
      if (url.pathname === "/api/preflight") {
        json(response, 200, { preflight: await checkPreflight({ repoRoot }) });
        return;
      }
      if (url.pathname === "/api/domain-packs") {
        json(response, 200, { domain_packs: await readDomainPackSummaries(repoRoot) });
        return;
      }
      if (url.pathname === "/api/tool-forge") {
        if (request.method === "POST") {
          json(response, 200, { tool: await proposeDashboardTool(repoRoot, await readBody(request)) });
          return;
        }
        json(response, 200, await readToolForgeSummary(repoRoot));
        return;
      }
      if (url.pathname === "/api/tool-forge/promote" && request.method === "POST") {
        json(response, 200, await promoteDashboardTool(repoRoot, await readBody(request)));
        return;
      }
      if (url.pathname === "/api/prompt-registry") {
        if (request.method === "POST") {
          json(response, 200, { prompt: await registerDashboardPrompt(repoRoot, await readBody(request)) });
          return;
        }
        json(response, 200, await readPromptRegistrySummary(repoRoot));
        return;
      }
      if (url.pathname === "/api/prompt-registry/evaluate" && request.method === "POST") {
        const body = await readBody(request);
        json(response, 200, { metrics: evaluatePromptRun({ claims: body.claims ?? [], evidence: body.evidence ?? [] }) });
        return;
      }
      if (url.pathname === "/api/runs") {
        const runs = await readDashboardRuns(repoRoot);
        const selected = runs[0] ? await loadRunDetail(repoRoot, runs[0].run_id) : null;
        json(response, 200, { runs, selected });
        return;
      }
      if (url.pathname === "/api/runs/start" && request.method === "POST") {
        json(response, 200, { run: await startDashboardRun(repoRoot, await readBody(request)) });
        return;
      }
      if (url.pathname === "/api/runs/start-live" && request.method === "POST") {
        json(response, 202, { run: await startDashboardLiveRun(repoRoot, await readBody(request), activeRuns) });
        return;
      }
      if (url.pathname === "/api/agent-runs/start" && request.method === "POST") {
        json(response, 202, { run: await startDashboardAgentPromptRun(repoRoot, await readBody(request), activeRuns, { agentAdapter }) });
        return;
      }
      if (url.pathname.match(/^\/api\/runs\/[^/]+\/stop$/) && request.method === "POST") {
        const runId = decodeURIComponent(url.pathname.split("/")[3]);
        json(response, 200, { run: await stopDashboardRun(repoRoot, runId, activeRuns, await readBody(request)) });
        return;
      }
      if (url.pathname.match(/^\/api\/runs\/[^/]+\/artifacts$/)) {
        const runId = decodeURIComponent(url.pathname.split("/")[3]);
        json(response, 200, { artifacts: await listRunArtifacts(repoRoot, runId) });
        return;
      }
      if (url.pathname.match(/^\/api\/runs\/[^/]+\/artifact$/)) {
        const runId = decodeURIComponent(url.pathname.split("/")[3]);
        json(response, 200, {
          artifact: await readRunArtifact(repoRoot, runId, url.searchParams.get("path"))
        });
        return;
      }
      if (url.pathname.match(/^\/api\/runs\/[^/]+\/artifact-raw$/)) {
        const runId = decodeURIComponent(url.pathname.split("/")[3]);
        await serveRunArtifactRaw(repoRoot, runId, url.searchParams.get("path"), response);
        return;
      }
      if (url.pathname.match(/^\/api\/runs\/[^/]+\/events\/stream$/) && request.method === "GET") {
        const runId = decodeURIComponent(url.pathname.split("/")[3]);
        await streamRunEvents(repoRoot, runId, response, activeRuns.get(runId) ?? null);
        return;
      }
      if (url.pathname.match(/^\/api\/runs\/[^/]+\/agent-turn$/) && request.method === "POST") {
        const runId = decodeURIComponent(url.pathname.split("/")[3]);
        json(response, 200, { run: await appendDashboardAgentTurn(repoRoot, runId, await readBody(request)) });
        return;
      }
      if (url.pathname.startsWith("/api/runs/")) {
        const runId = decodeURIComponent(url.pathname.slice("/api/runs/".length));
        json(response, 200, await loadRunDetail(repoRoot, runId));
        return;
      }
      await serveStatic(repoRoot, url.pathname, response);
    } catch (error) {
      json(response, 500, { error: error.message });
    }
  });
}

export async function startDashboardServer({ repoRoot, port = 4177, host = "127.0.0.1", agentAdapter = null }) {
  const server = createDashboardServer({ repoRoot, agentAdapter });
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, host, resolve);
  });
  const address = server.address();
  const actualPort = typeof address === "object" && address ? address.port : port;
  return {
    server,
    url: `http://${host}:${actualPort}/`
  };
}
