import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import os from "node:os";
import { ArlCodexdClient, mapAppServerEvent } from "../packages/appserver-client/src/index.mjs";
import { writeJson } from "../packages/core/src/index.mjs";
import {
  createAgentPlan,
  enforceAgentBudget,
  validateAcyclicHandoffs
} from "../services/orchestrator/src/agent-manager.mjs";
import { createApprovalRequest, decideApproval } from "../services/orchestrator/src/approval-manager.mjs";
import { createAppServerRunSession } from "../services/orchestrator/src/appserver-run-session.mjs";
import {
  runAppServerObjective,
  runArlCodexdObjective,
  runBundledCodexObjective,
  runOpenRouterAgentObjective
} from "../services/orchestrator/src/run-manager.mjs";
import { runMultiAgentFixture } from "../services/orchestrator/src/multi-agent-runner.mjs";

const repoRoot = process.cwd();

test("ArlCodexdClient can read runtime info, attach a run, and use ARL protocol methods", async () => {
  const runRoot = await mkdtemp(path.join(os.tmpdir(), "arl-appserver-"));
  await writeJson(path.join(runRoot, "evidence.json"), [
    { evidence_id: "evidence_001", summary: "fixture evidence" }
  ]);
  const client = new ArlCodexdClient({ repoRoot, runRoot }).start();
  try {
    const initialized = await client.initialize();
    assert.equal(initialized.server_info.runtime_name, "arl-codex");
    const info = await client.runtimeInfo();
    assert.equal(info.runtime_name, "arl-codex");
    const attached = await client.attachRun();
    assert.equal(attached.attached, true);
    const threadStarted = client.waitForNotification("thread/started");
    const thread = await client.createThreadForRole("Planner", "objective-1");
    assert.equal(thread.thread.role, "Planner");
    assert.equal((await threadStarted).params.role, "Planner");
    const turnCompleted = client.waitForNotification("turn/completed");
    await client.startTurn({ threadId: thread.thread.id, role: "Planner", input: "Plan with evidence." });
    assert.equal((await turnCompleted).params.status, "completed");
    const evidence = await client.listEvidence();
    assert.equal(evidence.evidence[0].evidence_id, "evidence_001");
    const policy = await client.setPolicy({ sandbox: "read-only", approval_policy: "never", network: "none" });
    assert.equal(policy.updated, true);
    assert.equal((await client.getPolicy()).sandbox, "read-only");
    const approval = await client.respondApproval({ approvalId: "approval_1", decision: "deny", reason: "fixture" });
    assert.equal(approval.accepted, true);
  } finally {
    await client.stop();
    await rm(runRoot, { recursive: true, force: true });
  }
});

test("AppServerRunSession persists raw and mapped streamed events", async () => {
  const runRoot = await mkdtemp(path.join(os.tmpdir(), "arl-appserver-session-"));
  const session = await createAppServerRunSession({ repoRoot, runRoot, runId: "run_1" });
  try {
    const completed = session.waitForNotification("turn/completed");
    const thread = await session.createThreadForRole("Builder", "objective-1");
    await session.startTurn({ threadId: thread.thread.id, role: "Builder", input: "Create typed artifact." });
    await completed;
    await session.drain();
    const raw = await readFile(path.join(runRoot, "logs", "appserver-raw.jsonl"), "utf8");
    const mapped = await readFile(path.join(runRoot, "logs", "appserver-events.jsonl"), "utf8");
    assert.ok(raw.includes("turn/completed"));
    assert.ok(mapped.includes("appserver.turn/completed"));
  } finally {
    await session.stop();
    await rm(runRoot, { recursive: true, force: true });
  }
});

test("runAppServerObjective creates run folder with app-server stream logs", async () => {
  const result = await runAppServerObjective(path.join(repoRoot, "examples", "objectives", "code-bugfix.yaml"), repoRoot);
  try {
    assert.equal(result.manifest.runtime.kind, "app_server_shim");
    assert.ok(result.appServer.notification_count >= 3);
    const mapped = await readFile(path.join(result.runRoot, "logs", "appserver-events.jsonl"), "utf8");
    assert.ok(mapped.includes("appserver.turn/completed"));
    const claims = JSON.parse(await readFile(path.join(result.runRoot, "claims.json"), "utf8"));
    assert.ok(claims.some((claim) => claim.claim_id === "claim_appserver_001"));
    const report = await readFile(path.join(result.runRoot, "report.md"), "utf8");
    assert.ok(report.includes("app-server shim"));
    const hashes = JSON.parse(await readFile(path.join(result.runRoot, "hashes.json"), "utf8"));
    assert.ok(hashes["logs/appserver-events.jsonl"]);
  } finally {
    await rm(result.runRoot, { recursive: true, force: true });
  }
});

test("runBundledCodexObjective smokes bundled runtime metadata into evidence", async () => {
  const result = await runBundledCodexObjective(path.join(repoRoot, "examples", "objectives", "code-bugfix.yaml"), repoRoot);
  try {
    assert.equal(result.manifest.runtime.kind, "bundled_upstream_codex");
    assert.equal(result.runtimeInfo.runtime_name, "arl-codex");
    const claims = JSON.parse(await readFile(path.join(result.runRoot, "claims.json"), "utf8"));
    assert.ok(claims.some((claim) => claim.claim_id === "claim_bundled_runtime_001"));
    const info = JSON.parse(await readFile(path.join(result.runRoot, "logs", "bundled-runtime-info.json"), "utf8"));
    assert.equal(info.upstream_codex_commit, "163eac9306e86b38c5ab3986eefd5fd3be616b06");
    assert.equal(result.verification.verifierReport.status, "passed");
  } finally {
    await rm(result.runRoot, { recursive: true, force: true });
  }
});

test("runArlCodexdObjective exposes final arl-codexd runtime alias", async () => {
  const result = await runArlCodexdObjective(path.join(repoRoot, "examples", "objectives", "code-bugfix.yaml"), repoRoot);
  try {
    assert.equal(result.manifest.runtime.kind, "arl_codexd");
    assert.ok(result.appServer.notification_count >= 3);
    const report = await readFile(path.join(result.runRoot, "report.md"), "utf8");
    assert.ok(report.includes("Mode: arl_codexd"));
    assert.equal(result.verification.verifierReport.status, "passed");
  } finally {
    await rm(result.runRoot, { recursive: true, force: true });
  }
});

test("runOpenRouterAgentObjective writes a single-agent model-backed artifact", async () => {
  const result = await runOpenRouterAgentObjective(
    path.join(repoRoot, "examples", "objectives", "code-bugfix-openrouter-smoke.yaml"),
    repoRoot,
    {
      apiKey: "test-key",
      endpoint: "https://openrouter.ai/api/v1/chat/completions",
      model: "openai/gpt-5.4-mini",
      fetchImpl: async (_endpoint, request) => {
        const body = JSON.parse(request.body);
        return {
          status: 200,
          text: async () => JSON.stringify({
            id: "mock_single_agent",
            object: "chat.completion",
            created: 1778170002,
            model: body.model,
            choices: [
              {
                index: 0,
                finish_reason: "stop",
                message: {
                  role: "assistant",
                  content: "Hypothesis: parser issue is reproducible. Experiment: collect targeted logs. Unknowns: exact failing fixture."
                }
              }
            ],
            usage: { prompt_tokens: 20, completion_tokens: 20, total_tokens: 40 }
          })
        };
      }
    }
  );
  try {
    assert.equal(result.manifest.runtime.kind, "openrouter_single_agent");
    assert.equal(result.agent.agent_id, "agent_001");
    const agent = JSON.parse(await readFile(path.join(result.runRoot, "artifacts", "agents", "agent_001.json"), "utf8"));
    assert.equal(agent.runtime, "openrouter_model");
    const claims = JSON.parse(await readFile(path.join(result.runRoot, "claims.json"), "utf8"));
    assert.ok(claims.some((claim) => claim.claim_id === "claim_single_agent_001"));
    assert.equal(result.verification.verifierReport.status, "passed");
  } finally {
    await rm(result.runRoot, { recursive: true, force: true });
  }
});

test("orchestrator creates typed agent plans", () => {
  const agents = createAgentPlan({ id: "objective-1" });
  assert.equal(agents.length, 8);
  assert.ok(agents.every((agent) => agent.output_mode === "typed_artifacts"));
  assert.ok(agents.some((agent) => agent.role === "Toolsmith"));
  assert.ok(agents.some((agent) => agent.role === "Domain Specialist"));
});

test("agent planner enforces budgets and rejects handoff cycles", () => {
  assert.throws(() => enforceAgentBudget({ budgets: { max_agent_turns: 2 } }, ["A", "B", "C"]));
  assert.deepEqual(validateAcyclicHandoffs([
    { from: "a", to: "b" },
    { from: "b", to: "c" }
  ]), { valid: true, error: null });
  assert.equal(validateAcyclicHandoffs([
    { from: "a", to: "b" },
    { from: "b", to: "a" }
  ]).valid, false);
});

test("runMultiAgentFixture creates separate threads and typed artifacts", async () => {
  const result = await runMultiAgentFixture(path.join(repoRoot, "examples", "objectives", "code-bugfix.yaml"), repoRoot);
  try {
    assert.equal(result.manifest.runtime.kind, "multi_agent_app_server_shim");
    assert.equal(result.agents.length, 8);
    assert.equal(new Set(result.agents.map((agent) => agent.thread_id)).size, 8);
    const plan = JSON.parse(await readFile(path.join(result.runRoot, "artifacts", "multi_agent_plan.json"), "utf8"));
    assert.equal(plan.outputs.length, 8);
    const claims = JSON.parse(await readFile(path.join(result.runRoot, "claims.json"), "utf8"));
    assert.ok(claims.some((claim) => claim.claim_id === "claim_multi_agent_001"));
    assert.equal(result.verification.verifierReport.status, "passed");
  } finally {
    await rm(result.runRoot, { recursive: true, force: true });
  }
});

test("approval manager validates allowed decisions", () => {
  const request = createApprovalRequest({
    runId: "run_1",
    agentId: "agent_001",
    action: "execute_command",
    command: "npm test",
    riskLevel: "low",
    reason: "allowed test command"
  });
  assert.equal(decideApproval(request, "deny").status, "deny");
  assert.throws(() => decideApproval(request, "maybe"));
});

test("app-server event mapper creates ARL ledger events", () => {
  const mapped = mapAppServerEvent({ method: "thread.started" }, "run_1", 3);
  assert.equal(mapped.type, "appserver.thread.started");
  assert.equal(mapped.run_id, "run_1");
  const item = mapAppServerEvent({
    method: "item/completed",
    params: {
      item: {
        type: "command",
        command: "pytest",
        uri: "logs/pytest.txt"
      }
    }
  }, "run_1", 4);
  assert.equal(item.evidence_candidate.type, "test_result");
  assert.equal(item.evidence_candidate.producer, "arl-codexd");
});
