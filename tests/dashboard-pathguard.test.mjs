import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import http from "node:http";
import { spawnSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import { pathExists, readJson, writeJson } from "../packages/core/src/fs-utils.mjs";
import { ExternalCodexExecAdapter, isPathInside, loadObjective } from "../packages/core/src/index.mjs";
import { startDashboardServer } from "../packages/cli/src/dashboard-server.mjs";

const repoRoot = process.cwd();

async function readStreamUntil(reader, state, predicate, { timeoutMs = 2000, label = "SSE condition" } = {}) {
  const decoder = new TextDecoder();
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const remaining = Math.max(1, deadline - Date.now());
    const read = await Promise.race([
      reader.read(),
      new Promise((_, reject) => setTimeout(() => reject(new Error(`${label} timeout`)), remaining))
    ]);
    if (read.done) return state.text;
    state.text += decoder.decode(read.value, { stream: true });
    if (predicate(state.text)) return state.text;
  }
  throw new Error(`${label} timeout`);
}

async function startFakeOpenRouter({ assertBody, delayMs = 0 } = {}) {
  const server = http.createServer(async (request, response) => {
    let raw = "";
    for await (const chunk of request) raw += chunk;
    const parsed = JSON.parse(raw || "{}");
    assertBody?.(parsed, request);
    if (delayMs > 0) await new Promise((resolve) => setTimeout(resolve, delayMs));
    response.writeHead(200, { "content-type": "application/json; charset=utf-8" });
    response.end(JSON.stringify({
      id: "dashboard-openrouter-fixture",
      model: parsed.model,
      choices: [
        {
          message: {
            role: "assistant",
            content: "Dashboard OpenRouter fixture completed with explicit unknowns."
          }
        }
      ],
      usage: { prompt_tokens: 20, completion_tokens: 9, total_tokens: 29 }
    }));
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  return {
    server,
    url: `http://127.0.0.1:${address.port}/api/v1/chat/completions`
  };
}

test("dashboard shell exposes required mission-control surfaces", async () => {
  const html = await readFile(path.join(repoRoot, "packages", "ui-autoresearch", "index.html"), "utf8");
  const app = await readFile(path.join(repoRoot, "packages", "ui-autoresearch", "src", "app.js"), "utf8");
  for (const surface of [
    "Codex CLI Research Lab",
    "Research Agent",
    "Live Console",
    "Agent Threads",
    "Artifacts",
    "Verifier",
    "Approvals",
    "Runtime Settings",
    "Domain Packs",
    "Tool Forge",
    "Prompt Registry",
    "Developer Drawer"
  ]) {
    assert.ok(html.includes(surface), surface);
  }
  for (const control of ["agent-prompt", "run-agent-prompt", "save-objective", "stop-run", "developer-drawer", "objective-select", "runtime-select", "new-objective-title", "new-objective-goal", "new-objective-domain", "new-objective-risk", "new-objective-minutes", "new-objective-turns", "new-objective-tools", "new-objective-cost", "new-objective-outputs", "new-objective-commands", "openrouter_model", "openrouter_single_agent", "runtime-model", "runtime-reasoning"]) {
    assert.ok(html.includes(control), control);
  }
  for (const label of ["Prompt", "Title", "Goal", "Domain", "Risk", "Minutes", "Turns", "Tools", "Cost", "Outputs", "Commands", "Objective", "Runtime", "Model", "Think"]) {
    assert.ok(html.includes(`<span class="field-label">${label}</span>`), label);
  }
  assert.ok(html.indexOf("external_codex_cli") < html.indexOf("dry_run"));
  assert.ok(html.includes("bundled_codex - diagnostic smoke"));
  assert.ok(html.includes("openrouter_model - diagnostic model call"));
  assert.equal(html.includes("id=\"start-run\""), false);
  assert.equal(html.includes("id=\"start-live-run\""), false);
  assert.equal(html.includes("id=\"record-agent-turn\""), false);
  assert.ok(app.includes("smoke helper"));
  assert.ok(app.includes("helper_command"));
  assert.ok(app.includes("executionSummary"));
  assert.ok(app.includes("/api/agent-runs/start"));
  assert.ok(app.includes("/stop"));
});

test("dashboard shell passes static accessibility smoke", async () => {
  const html = await readFile(path.join(repoRoot, "packages", "ui-autoresearch", "index.html"), "utf8");
  assert.match(html, /<html lang="en">/);
  assert.match(html, /<main class="shell"[^>]*>/);
  assert.match(html, /<section class="workbench">/);
  assert.match(html, /<h1 id="dashboard-title">Autoresearch Lab<\/h1>/);

  const ids = [...html.matchAll(/\sid="([^"]+)"/g)].map((match) => match[1]);
  assert.equal(new Set(ids).size, ids.length, "dashboard shell must not contain duplicate IDs");
  const idSet = new Set(ids);
  for (const [, href] of html.matchAll(/href="#([^"]+)"/g)) {
    assert.equal(idSet.has(href), true, `missing anchor target #${href}`);
  }

  for (const [tag] of html.matchAll(/<(input|select|button)\b[^>]*>/g)) {
    assert.match(tag, /aria-label=|aria-labelledby=/, `${tag} needs an accessible label`);
  }
  assert.match(html, /id="start-status"[^>]+aria-live="polite"/);
  assert.match(html, /id="events"[^>]+aria-live="polite"/);
});

test("dashboard dev server exposes run API and static shell", async () => {
  const { server, url } = await startDashboardServer({ repoRoot, port: 0 });
  try {
    const health = await fetch(`${url}api/health`);
    assert.equal(health.status, 200);
    const runs = await fetch(`${url}api/runs`);
    assert.equal(runs.status, 200);
    const payload = await runs.json();
    assert.equal(Array.isArray(payload.runs), true);
    const shell = await fetch(url);
    assert.equal(shell.status, 200);
    assert.ok((await shell.text()).includes("Autoresearch Lab"));
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test("dashboard API lists objectives, starts a run, and lists artifacts", async () => {
  const { server, url } = await startDashboardServer({ repoRoot, port: 0 });
  let runId = null;
  try {
    const objectives = await fetch(`${url}api/objectives`);
    assert.equal(objectives.status, 200);
    const objectivePayload = await objectives.json();
    assert.ok(objectivePayload.objectives.some((item) => item.id === "code-bugfix"));

    const started = await fetch(`${url}api/runs/start`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        objective_path: "examples/objectives/code-bugfix.yaml",
        runtime: "dry_run"
      })
    });
    assert.equal(started.status, 200);
    const payload = await started.json();
    runId = payload.run.run_id;
    assert.equal(payload.run.manifest.runtime.kind, "dry_run");

    const artifacts = await fetch(`${url}api/runs/${encodeURIComponent(runId)}/artifacts`);
    assert.equal(artifacts.status, 200);
    const artifactPayload = await artifacts.json();
    assert.ok(artifactPayload.artifacts.some((item) => item.path === "artifacts/final-message.md"));

    const workspaceArtifactsRoot = path.join(repoRoot, ".arl", "runs", runId, "workspace", "artifacts");
    await mkdir(workspaceArtifactsRoot, { recursive: true });
    await writeFile(
      path.join(workspaceArtifactsRoot, "chart.svg"),
      "<svg xmlns='http://www.w3.org/2000/svg'></svg>\n",
      "utf8"
    );
    const workspaceArtifacts = await fetch(`${url}api/runs/${encodeURIComponent(runId)}/artifacts`);
    assert.equal(workspaceArtifacts.status, 200);
    const workspaceArtifactPayload = await workspaceArtifacts.json();
    assert.ok(workspaceArtifactPayload.artifacts.some((item) => item.path === "workspace/artifacts/chart.svg"));

    const rawWorkspaceArtifact = await fetch(`${url}api/runs/${encodeURIComponent(runId)}/artifact-raw?path=${encodeURIComponent("workspace/artifacts/chart.svg")}`);
    assert.equal(rawWorkspaceArtifact.status, 200);
    assert.match(rawWorkspaceArtifact.headers.get("content-type") ?? "", /image\/svg\+xml/);
    assert.ok((await rawWorkspaceArtifact.text()).includes("<svg"));

    const artifact = await fetch(`${url}api/runs/${encodeURIComponent(runId)}/artifact?path=${encodeURIComponent("artifacts/final-message.md")}`);
    assert.equal(artifact.status, 200);
    const artifactDetail = await artifact.json();
    assert.equal(artifactDetail.artifact.path, "artifacts/final-message.md");
    assert.ok(artifactDetail.artifact.content.includes("Dry-run completed"));

    const steered = await fetch(`${url}api/runs/${encodeURIComponent(runId)}/agent-turn`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        role: "Reviewer",
        input: "Check local evidence links."
      })
    });
    assert.equal(steered.status, 200);
    const steeredPayload = await steered.json();
    assert.equal(steeredPayload.run.manifest.summary.dashboard_steering, true);
    assert.ok(steeredPayload.run.claims.some((claim) => claim.text.includes("dashboard-steered Reviewer turn")));

    const steeredArtifacts = await fetch(`${url}api/runs/${encodeURIComponent(runId)}/artifacts`);
    const steeredArtifactPayload = await steeredArtifacts.json();
    assert.ok(steeredArtifactPayload.artifacts.some((item) => item.path.startsWith("artifacts/agent_steering/")));

    const traversal = await fetch(`${url}api/runs/${encodeURIComponent(runId)}/artifact?path=${encodeURIComponent("../manifest.json")}`);
    assert.equal(traversal.status, 500);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    if (runId) await rm(path.join(repoRoot, ".arl", "runs", runId), { recursive: true, force: true });
  }
});

test("dashboard API streams run events as SSE", async () => {
  const { server, url } = await startDashboardServer({ repoRoot, port: 0 });
  let runId = null;
  try {
    const started = await fetch(`${url}api/runs/start`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        objective_path: "examples/objectives/code-bugfix.yaml",
        runtime: "dry_run"
      })
    });
    assert.equal(started.status, 200);
    const payload = await started.json();
    runId = payload.run.run_id;

    const stream = await fetch(`${url}api/runs/${encodeURIComponent(runId)}/events/stream`);
    assert.equal(stream.status, 200);
    assert.match(stream.headers.get("content-type") ?? "", /text\/event-stream/);
    const body = await stream.text();
    assert.ok(body.includes("event: arl-event"));
    assert.ok(body.includes("objective.validated"));
    assert.ok(body.includes("runtime.turn_completed"));
    assert.ok(body.includes("event: arl-stream-end"));
  } finally {
    await new Promise((resolve) => server.close(resolve));
    if (runId) await rm(path.join(repoRoot, ".arl", "runs", runId), { recursive: true, force: true });
  }
});

test("dashboard agent run starts asynchronously and streams Codex CLI events before exit", async () => {
  const tmp = await mkdtemp(path.join(os.tmpdir(), "dashboard-agent-codex-"));
  const fakeCodex = path.join(tmp, "fake-codex.mjs");
  await writeFile(fakeCodex, `
import { readFileSync, writeFileSync } from "node:fs";
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const args = process.argv.slice(2);
if (args.includes("--version")) {
  console.log("fake-codex 1.0.0");
  process.exit(0);
}
readFileSync(0, "utf8");
const finalIndex = args.indexOf("--output-last-message");
writeFileSync(args[finalIndex + 1], "dashboard fake final\\n", "utf8");
await sleep(80);
console.log(JSON.stringify({ type: "thread.started", thread_id: "thread_dashboard" }));
await sleep(900);
console.error("dashboard stream warning");
writeFileSync(process.env.ARL_ARTIFACTS_DIR + "/dashboard-stream.svg", "<svg xmlns='http://www.w3.org/2000/svg'></svg>\\n", "utf8");
console.log(JSON.stringify({ type: "item.completed", item: { type: "command_execution", command: "python experiment.py", exit_code: 0 } }));
await sleep(80);
console.log(JSON.stringify({ type: "turn.completed" }));
`, "utf8");
  const adapter = new ExternalCodexExecAdapter({ codexCommand: process.execPath, baseArgs: [fakeCodex] });
  const { server, url } = await startDashboardServer({ repoRoot, port: 0, agentAdapter: adapter });
  let runId = null;
  let objectivePath = null;
  try {
    const startedAt = Date.now();
    const started = await fetch(`${url}api/agent-runs/start`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        prompt: "Create a chart artifact from a fake dashboard run.",
        timeout_ms: 5000
      })
    });
    const elapsedMs = Date.now() - startedAt;
    assert.equal(started.status, 202);
    assert.ok(elapsedMs < 700, `agent start should return before fake process exits, got ${elapsedMs}ms`);
    const startedPayload = await started.json();
    runId = startedPayload.run.run_id;
    objectivePath = startedPayload.run.objective_path;
    assert.equal(startedPayload.run.runtime, "external_codex_cli");

    const stream = await fetch(`${url}api/runs/${encodeURIComponent(runId)}/events/stream`);
    assert.equal(stream.status, 200);
    assert.match(stream.headers.get("content-type") ?? "", /text\/event-stream/);
    assert.ok(stream.body);
    const reader = stream.body.getReader();
    const state = { text: "" };
    await readStreamUntil(reader, state, (text) => text.includes("runtime.thread_started"), {
      timeoutMs: 1500,
      label: "thread_started"
    });

    const during = await fetch(`${url}api/runs/${encodeURIComponent(runId)}`);
    const duringPayload = await during.json();
    assert.equal(duringPayload.manifest.status, "running");

    await readStreamUntil(
      reader,
      state,
      (text) => text.includes("runtime.stderr")
        && text.includes("command.completed")
        && text.includes("artifact.created")
        && text.includes("run.completed")
        && text.includes("event: arl-stream-end")
        && text.includes('"raw"'),
      { timeoutMs: 4000, label: "run completion stream" }
    );

    const stderr = await readFile(path.join(repoRoot, ".arl", "runs", runId, "logs", "external-codex.stderr.log"), "utf8");
    assert.match(stderr, /dashboard stream warning/);
    const detail = await fetch(`${url}api/runs/${encodeURIComponent(runId)}`);
    const detailPayload = await detail.json();
    assert.equal(detailPayload.manifest.status, "completed");
    assert.ok(detailPayload.evidence.some((item) => item.uri === "workspace/artifacts/dashboard-stream.svg"));
  } finally {
    await new Promise((resolve) => server.close(resolve));
    if (runId) await rm(path.join(repoRoot, ".arl", "runs", runId), { recursive: true, force: true });
    if (objectivePath) {
      await rm(path.join(repoRoot, objectivePath), { force: true });
      const objectiveId = path.basename(objectivePath, path.extname(objectivePath));
      await rm(path.join(repoRoot, "examples", "reports", `${objectiveId}.report.md`), { force: true });
    }
    await rm(tmp, { recursive: true, force: true });
  }
});

test("dashboard stop cancels an active agent run and emits run.cancelled", async () => {
  const tmp = await mkdtemp(path.join(os.tmpdir(), "dashboard-cancel-codex-"));
  const fakeCodex = path.join(tmp, "fake-codex.mjs");
  await writeFile(fakeCodex, `
import { readFileSync } from "node:fs";
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
if (process.argv.includes("--version")) {
  console.log("fake-codex 1.0.0");
  process.exit(0);
}
readFileSync(0, "utf8");
await sleep(80);
console.log(JSON.stringify({ type: "thread.started", thread_id: "thread_cancel" }));
await sleep(10000);
`, "utf8");
  const adapter = new ExternalCodexExecAdapter({ codexCommand: process.execPath, baseArgs: [fakeCodex] });
  const { server, url } = await startDashboardServer({ repoRoot, port: 0, agentAdapter: adapter });
  let runId = null;
  let objectivePath = null;
  try {
    const started = await fetch(`${url}api/agent-runs/start`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        prompt: "Start a long fake run so the dashboard can stop it.",
        timeout_ms: 15000
      })
    });
    assert.equal(started.status, 202);
    const startedPayload = await started.json();
    runId = startedPayload.run.run_id;
    objectivePath = startedPayload.run.objective_path;

    const stream = await fetch(`${url}api/runs/${encodeURIComponent(runId)}/events/stream`);
    assert.equal(stream.status, 200);
    assert.ok(stream.body);
    const reader = stream.body.getReader();
    const state = { text: "" };
    await readStreamUntil(reader, state, (text) => text.includes("runtime.thread_started"), {
      timeoutMs: 1500,
      label: "cancel thread_started"
    });

    const stopped = await fetch(`${url}api/runs/${encodeURIComponent(runId)}/stop`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ reason: "test cancellation" })
    });
    assert.equal(stopped.status, 200);
    const stoppedPayload = await stopped.json();
    assert.equal(stoppedPayload.run.status, "cancelling");

    await readStreamUntil(
      reader,
      state,
      (text) => text.includes("run.cancelled") && text.includes('"status":"cancelled"'),
      { timeoutMs: 5000, label: "cancelled stream" }
    );
    const detail = await fetch(`${url}api/runs/${encodeURIComponent(runId)}`);
    const detailPayload = await detail.json();
    assert.equal(detailPayload.manifest.status, "cancelled");
  } finally {
    await new Promise((resolve) => server.close(resolve));
    if (runId) await rm(path.join(repoRoot, ".arl", "runs", runId), { recursive: true, force: true });
    if (objectivePath) {
      await rm(path.join(repoRoot, objectivePath), { force: true });
      const objectiveId = path.basename(objectivePath, path.extname(objectivePath));
      await rm(path.join(repoRoot, "examples", "reports", `${objectiveId}.report.md`), { force: true });
    }
    await rm(tmp, { recursive: true, force: true });
  }
});

test("dashboard API creates objectives and handles approval decisions", async () => {
  const { server, url } = await startDashboardServer({ repoRoot, port: 0 });
  const title = `Dashboard Objective ${Date.now()}`;
  const objectiveId = title.toLowerCase().replace(/[^a-z0-9_-]+/g, "-").replace(/^-+|-+$/g, "");
  const objectivePath = path.join(repoRoot, ".arl", "objectives", `${objectiveId}.yaml`);
  const approvalsPath = path.join(repoRoot, ".arl", "approvals", "queue.json");
  let approvalId = null;
  try {
    const created = await fetch(`${url}api/objectives`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        title,
        goal: "Create an evidence-linked report from the dashboard.",
        domain: "security",
        risk_level: "medium",
        max_minutes: 12,
        max_agent_turns: 4,
        max_tool_calls: 25,
        max_estimated_cost_usd: 1.5,
        required_outputs: "hypotheses.json, verifier_report.json, report.md",
        allowed_commands: "node, npm, cargo test"
      })
    });
    assert.equal(created.status, 200);
    const createdPayload = await created.json();
    assert.equal(createdPayload.objective.id, objectiveId);
    assert.equal(createdPayload.objective.domain, "security");
    assert.equal(createdPayload.objective.risk_level, "medium");

    const loadedObjective = await loadObjective(objectivePath);
    assert.equal(loadedObjective.data.budgets.max_minutes, 12);
    assert.equal(loadedObjective.data.budgets.max_agent_turns, 4);
    assert.equal(loadedObjective.data.budgets.max_tool_calls, 25);
    assert.equal(loadedObjective.data.budgets.max_estimated_cost_usd, 1.5);
    assert.ok(loadedObjective.data.required_outputs.includes("verifier_report.json"));
    assert.ok(loadedObjective.data.permissions.commands.allow.includes("cargo test"));

    const listed = await fetch(`${url}api/objectives`);
    const listedPayload = await listed.json();
    assert.ok(listedPayload.objectives.some((item) => item.id === objectiveId));

    const queued = await fetch(`${url}api/approvals`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        runId: "dashboard-test-run",
        agentId: "agent_001",
        action: "execute_command",
        command: "npm test",
        riskLevel: "low",
        reason: "dashboard approval fixture"
      })
    });
    assert.equal(queued.status, 200);
    const queuedPayload = await queued.json();
    approvalId = queuedPayload.approval.approval_id;
    assert.equal(queuedPayload.approval.status, "pending");

    const decided = await fetch(`${url}api/approvals/respond`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        approval_id: approvalId,
        decision: "deny",
        reason: "test"
      })
    });
    assert.equal(decided.status, 200);
    const decidedPayload = await decided.json();
    assert.equal(decidedPayload.approval.status, "deny");
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await rm(objectivePath, { force: true });
    if (approvalId && await pathExists(approvalsPath)) {
      const approvals = await readJson(approvalsPath);
      await writeJson(approvalsPath, approvals.filter((item) => item.approval_id !== approvalId));
    }
  }
});

test("dashboard API exposes multi-agent thread summaries", async () => {
  const { server, url } = await startDashboardServer({ repoRoot, port: 0 });
  let runId = null;
  try {
    const started = await fetch(`${url}api/runs/start`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        objective_path: "examples/objectives/code-bugfix.yaml",
        runtime: "multi_agent_shim"
      })
    });
    assert.equal(started.status, 200);
    const payload = await started.json();
    runId = payload.run.run_id;
    assert.equal(payload.run.agent_threads.length, 8);
    assert.ok(payload.run.agent_threads.every((agent) => agent.thread_id));
  } finally {
    await new Promise((resolve) => server.close(resolve));
    if (runId) await rm(path.join(repoRoot, ".arl", "runs", runId), { recursive: true, force: true });
  }
});

test("dashboard API exposes runtime, domain, tool, and prompt surfaces", async () => {
  const { server, url } = await startDashboardServer({ repoRoot, port: 0 });
  const suffix = Date.now();
  const toolId = `dashboard_tool_${suffix}`;
  const promptId = `dashboard_prompt_${suffix}`;
  const toolPath = path.join(repoRoot, ".arl", "tools", `${toolId}.json`);
  const promptPath = path.join(repoRoot, ".arl", "prompts", `${promptId}.0.1.0.json`);
  try {
    const runtime = await fetch(`${url}api/runtime`);
    assert.equal(runtime.status, 200);
    const runtimePayload = await runtime.json();
    assert.equal(runtimePayload.runtime.binaries.arl_codexd.present, true);
    assert.ok(runtimePayload.runtime.modes.includes("arl_codexd"));

    const preflight = await fetch(`${url}api/preflight`);
    assert.equal(preflight.status, 200);
    const preflightPayload = await preflight.json();
    assert.match(preflightPayload.preflight.openrouter_live_smoke.approval_command, /code-bugfix-openrouter-smoke\.yaml/);
    assert.match(preflightPayload.preflight.openrouter_live_smoke.helper_command, /run-openrouter-smoke\.ps1/);

    const domains = await fetch(`${url}api/domain-packs`);
    assert.equal(domains.status, 200);
    const domainPayload = await domains.json();
    assert.equal(domainPayload.domain_packs.length, 7);
    assert.ok(domainPayload.domain_packs.every((pack) => pack.valid));

    const tools = await fetch(`${url}api/tool-forge`);
    assert.equal(tools.status, 200);
    assert.equal(Array.isArray((await tools.json()).tools), true);

    const proposed = await fetch(`${url}api/tool-forge`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        tool_id: toolId,
        name: "Dashboard Fixture Tool",
        input_schema: {},
        output_schema: {}
      })
    });
    assert.equal(proposed.status, 200);
    const proposedPayload = await proposed.json();
    assert.equal(proposedPayload.tool.status, "quarantined");

    const promoted = await fetch(`${url}api/tool-forge/promote`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ tool_id: toolId })
    });
    assert.equal(promoted.status, 200);
    const promotedPayload = await promoted.json();
    assert.equal(promotedPayload.promoted, false);
    assert.ok(promotedPayload.missing.includes("tests"));

    const prompts = await fetch(`${url}api/prompt-registry`);
    assert.equal(prompts.status, 200);
    assert.equal(Array.isArray((await prompts.json()).prompts), true);

    const registered = await fetch(`${url}api/prompt-registry`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        prompt_id: promptId,
        version: "0.1.0",
        role: "Planner",
        template: "Plan with evidence."
      })
    });
    assert.equal(registered.status, 200);
    const registeredPayload = await registered.json();
    assert.ok(registeredPayload.prompt.hash.startsWith("sha256:"));

    const evaluated = await fetch(`${url}api/prompt-registry/evaluate`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        claims: [{ status: "supported", evidence_ids: ["e1"] }],
        evidence: [{ evidence_id: "e1" }]
      })
    });
    assert.equal(evaluated.status, 200);
    const evaluatedPayload = await evaluated.json();
    assert.equal(evaluatedPayload.metrics.unsupported_claim_rate, 0);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await rm(toolPath, { force: true });
    await rm(promptPath, { force: true });
  }
});

test("dashboard API can start bundled and arl-codexd runtime aliases", async () => {
  const { server, url } = await startDashboardServer({ repoRoot, port: 0 });
  const runIds = [];
  try {
    for (const [runtime, kind] of [["bundled_codex", "bundled_upstream_codex"], ["arl_codexd", "arl_codexd"]]) {
      const started = await fetch(`${url}api/runs/start`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          objective_path: "examples/objectives/code-bugfix.yaml",
          runtime
        })
      });
      assert.equal(started.status, 200);
      const payload = await started.json();
      runIds.push(payload.run.run_id);
      assert.equal(payload.run.manifest.runtime.kind, kind);
    }
  } finally {
    await new Promise((resolve) => server.close(resolve));
    for (const runId of runIds) {
      await rm(path.join(repoRoot, ".arl", "runs", runId), { recursive: true, force: true });
    }
  }
});

test("dashboard API can start OpenRouter model runtime with reasoning controls", async () => {
  const { server, url } = await startDashboardServer({ repoRoot, port: 0 });
  const fake = await startFakeOpenRouter({
    assertBody(body, request) {
      assert.equal(request.headers.authorization, "Bearer dashboard_fake_key");
      assert.equal(body.model, "openai/gpt-5.4-mini");
      assert.equal(body.reasoning?.effort, "low");
    }
  });
  const previousKey = process.env.OPENROUTER_API_KEY;
  process.env.OPENROUTER_API_KEY = "dashboard_fake_key";
  let runId = null;
  try {
    const started = await fetch(`${url}api/runs/start`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        objective_path: "examples/objectives/code-bugfix.yaml",
        runtime: "openrouter_model",
        model: "openai/gpt-5.4-mini",
        endpoint: fake.url,
        reasoning: "low"
      })
    });
    assert.equal(started.status, 200);
    const payload = await started.json();
    runId = payload.run.run_id;
    assert.equal(payload.run.manifest.runtime.kind, "openrouter_model");
    assert.equal(payload.run.manifest.summary.model_execution, true);
    assert.equal(payload.run.manifest.summary.reasoning_header_used, true);
    assert.ok(payload.run.evidence.some((item) => item.evidence_id === "evidence_openrouter_response"));
  } finally {
    if (previousKey === undefined) {
      delete process.env.OPENROUTER_API_KEY;
    } else {
      process.env.OPENROUTER_API_KEY = previousKey;
    }
    await new Promise((resolve) => fake.server.close(resolve));
    await new Promise((resolve) => server.close(resolve));
    if (runId) await rm(path.join(repoRoot, ".arl", "runs", runId), { recursive: true, force: true });
  }
});

test("dashboard API can start OpenRouter single-agent runtime", async () => {
  const { server, url } = await startDashboardServer({ repoRoot, port: 0 });
  const fake = await startFakeOpenRouter({
    assertBody(body) {
      assert.equal(body.model, "openai/gpt-5.4-mini");
    }
  });
  const previousKey = process.env.OPENROUTER_API_KEY;
  process.env.OPENROUTER_API_KEY = "dashboard_agent_fake_key";
  let runId = null;
  try {
    const started = await fetch(`${url}api/runs/start`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        objective_path: "examples/objectives/code-bugfix-openrouter-smoke.yaml",
        runtime: "openrouter_single_agent",
        model: "openai/gpt-5.4-mini",
        endpoint: fake.url
      })
    });
    assert.equal(started.status, 200);
    const payload = await started.json();
    runId = payload.run.run_id;
    assert.equal(payload.run.manifest.runtime.kind, "openrouter_single_agent");
    assert.equal(payload.run.manifest.summary.single_agent, true);
    assert.ok(payload.run.claims.some((claim) => claim.claim_id === "claim_single_agent_001"));
  } finally {
    if (previousKey === undefined) {
      delete process.env.OPENROUTER_API_KEY;
    } else {
      process.env.OPENROUTER_API_KEY = previousKey;
    }
    await new Promise((resolve) => fake.server.close(resolve));
    await new Promise((resolve) => server.close(resolve));
    if (runId) await rm(path.join(repoRoot, ".arl", "runs", runId), { recursive: true, force: true });
  }
});

test("dashboard live start tails OpenRouter run events until completion", async () => {
  const { server, url } = await startDashboardServer({ repoRoot, port: 0 });
  const fake = await startFakeOpenRouter({
    delayMs: 150,
    assertBody(body) {
      assert.equal(body.model, "openai/gpt-5.4-mini");
      assert.equal(body.reasoning?.effort, "low");
    }
  });
  const previousKey = process.env.OPENROUTER_API_KEY;
  process.env.OPENROUTER_API_KEY = "dashboard_live_fake_key";
  let runId = null;
  try {
    const started = await fetch(`${url}api/runs/start-live`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        objective_path: "examples/objectives/code-bugfix.yaml",
        runtime: "openrouter_model",
        model: "openai/gpt-5.4-mini",
        endpoint: fake.url,
        reasoning: "low"
      })
    });
    assert.equal(started.status, 202);
    const startedPayload = await started.json();
    runId = startedPayload.run.run_id;
    assert.equal(startedPayload.run.status, "running");

    const stream = await fetch(`${url}api/runs/${encodeURIComponent(runId)}/events/stream`);
    assert.equal(stream.status, 200);
    const body = await stream.text();
    assert.ok(body.includes("runtime.openrouter_request_started"));
    assert.ok(body.includes("runtime.openrouter_response_received"));
    assert.ok(body.includes("event: arl-stream-end"));

    const detail = await fetch(`${url}api/runs/${encodeURIComponent(runId)}`);
    assert.equal(detail.status, 200);
    const detailPayload = await detail.json();
    assert.equal(detailPayload.manifest.runtime.kind, "openrouter_model");
    assert.equal(detailPayload.manifest.summary.model_execution, true);
  } finally {
    if (previousKey === undefined) {
      delete process.env.OPENROUTER_API_KEY;
    } else {
      process.env.OPENROUTER_API_KEY = previousKey;
    }
    await new Promise((resolve) => fake.server.close(resolve));
    await new Promise((resolve) => server.close(resolve));
    if (runId) await rm(path.join(repoRoot, ".arl", "runs", runId), { recursive: true, force: true });
  }
});

test("dashboard live start tails local app-server runtimes until completion", async () => {
  const { server, url } = await startDashboardServer({ repoRoot, port: 0 });
  const runIds = [];
  try {
    for (const [runtime, kind] of [["arl_codexd", "arl_codexd"], ["multi_agent_shim", "multi_agent_app_server_shim"]]) {
      const started = await fetch(`${url}api/runs/start-live`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          objective_path: "examples/objectives/code-bugfix.yaml",
          runtime
        })
      });
      assert.equal(started.status, 202);
      const startedPayload = await started.json();
      const runId = startedPayload.run.run_id;
      runIds.push(runId);
      assert.equal(startedPayload.run.status, "running");
      assert.equal(startedPayload.run.runtime, runtime);

      const stream = await fetch(`${url}api/runs/${encodeURIComponent(runId)}/events/stream`);
      assert.equal(stream.status, 200);
      const body = await stream.text();
      assert.ok(body.includes("appserver.turn/completed"));
      assert.ok(body.includes("event: arl-stream-end"));

      const detail = await fetch(`${url}api/runs/${encodeURIComponent(runId)}`);
      assert.equal(detail.status, 200);
      const detailPayload = await detail.json();
      assert.equal(detailPayload.manifest.runtime.kind, kind);
      if (runtime === "multi_agent_shim") {
        assert.equal(detailPayload.agent_threads.length, 8);
      }
    }
  } finally {
    await new Promise((resolve) => server.close(resolve));
    for (const runId of runIds) {
      await rm(path.join(repoRoot, ".arl", "runs", runId), { recursive: true, force: true });
    }
  }
});

test("pathguard fixture cases match JS boundary implementation", async () => {
  const cases = await readJson(path.join(repoRoot, "native", "pathguard", "tests", "pathguard_cases.json"));
  for (const item of cases) {
    assert.equal(isPathInside(item.root, item.candidate), item.allowed, item.candidate);
  }
});

test("native pathguard source exists with canonical boundary check", async () => {
  const source = await readFile(path.join(repoRoot, "native", "pathguard", "src", "pathguard.cpp"), "utf8");
  assert.ok(source.includes("weakly_canonical"));
  assert.ok(source.includes("blocked"));
});

test("compiled native pathguard binary matches fixture cases", async () => {
  const binary = path.join(repoRoot, "native", "pathguard", "build", "Release", "arl-pathguard.exe");
  assert.equal(await pathExists(binary), true);
  const cases = await readJson(path.join(repoRoot, "native", "pathguard", "tests", "pathguard_cases.json"));
  for (const item of cases) {
    const result = spawnSync(binary, [item.root, item.candidate], { encoding: "utf8" });
    assert.equal(result.status === 0, item.allowed, `${item.candidate}: ${result.stdout}${result.stderr}`);
  }
});
