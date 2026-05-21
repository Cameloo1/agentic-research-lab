import path from "node:path";
import {
  buildReport,
  buildResearchGraph,
  computeEvidenceHealth,
  DryRunRuntimeAdapter,
  loadObjective,
  pathExists,
  readJson,
  sha256File,
  validateObjective,
  verifyRun,
  writeJson
} from "../../../packages/core/src/index.mjs";
import { walkFiles, writeText } from "../../../packages/core/src/fs-utils.mjs";
import { createAppServerRunSession } from "./appserver-run-session.mjs";
import {
  createAgentPlan,
  enforceAgentBudget,
  validateAcyclicHandoffs
} from "./agent-manager.mjs";

function artifactForRole(agent) {
  const role = agent.role.toLowerCase();
  if (role.includes("investigator")) return "hypothesis.json";
  if (role.includes("planner")) return "experiment_plan.json";
  if (role.includes("builder")) return "implementation_patch.diff";
  if (role.includes("verifier")) return "verification_report.json";
  if (role.includes("reviewer")) return "review.json";
  if (role.includes("evidence")) return "evidence.json";
  if (role.includes("toolsmith")) return "tool_proposal.json";
  return "domain_notes.json";
}

async function refreshRunArtifacts({ runRoot, runId, objective, manifest, evidence, claims }) {
  const hypotheses = await readJson(path.join(runRoot, "artifacts", "hypotheses.json"));
  const experimentPlan = await readJson(path.join(runRoot, "artifacts", "experiment_plan.json"));
  await writeJson(path.join(runRoot, "evidence.json"), evidence);
  await writeJson(path.join(runRoot, "claims.json"), claims);
  const evidenceHealth = await computeEvidenceHealth({ claims, evidence, runRoot });
  const verifierReport = await verifyRun(runRoot);
  await writeText(path.join(runRoot, "report.md"), buildReport({
    objective,
    manifest,
    hypotheses,
    experimentPlan,
    claims,
    evidence,
    evidenceHealth,
    verifierReport
  }));
  await writeJson(path.join(runRoot, "research_graph.json"), buildResearchGraph({
    objective,
    manifest,
    hypotheses,
    experimentPlan,
    claims,
    evidence
  }));

  const hashes = {};
  for (const file of await walkFiles(runRoot)) {
    const relative = path.relative(runRoot, file).replaceAll("\\", "/");
    if (relative === "hashes.json") continue;
    if (!(await pathExists(file))) continue;
    hashes[relative] = await sha256File(file);
  }
  await writeJson(path.join(runRoot, "hashes.json"), hashes);
  return { evidenceHealth, verifierReport };
}

export async function runMultiAgentFixture(objectivePath, repoRoot = process.cwd(), { runId = null } = {}) {
  const loaded = await loadObjective(objectivePath);
  const validation = await validateObjective(loaded.data, repoRoot);
  if (!validation.valid) {
    throw new Error(validation.errors.join("\n"));
  }

  const agents = createAgentPlan(loaded.data);
  enforceAgentBudget(loaded.data, agents.map((agent) => agent.role));
  const handoffs = agents.slice(0, -1).map((agent, index) => ({
    from: agent.agent_id,
    to: agents[index + 1].agent_id,
    artifact: artifactForRole(agent)
  }));
  const handoffValidation = validateAcyclicHandoffs(handoffs);
  if (!handoffValidation.valid) {
    throw new Error(handoffValidation.error);
  }

  const adapter = new DryRunRuntimeAdapter();
  const run = await adapter.run({ objective: loaded.data, objectiveRaw: loaded.raw, repoRoot, ...(runId ? { runId } : {}) });
  const manifestPath = path.join(run.runRoot, "manifest.json");
  const manifest = await readJson(manifestPath);
  manifest.runtime.kind = "multi_agent_app_server_shim";
  manifest.runtime.app_server_protocol_version = "arl-app-server-shim-0.1.0";
  manifest.summary.multi_agent = true;
  manifest.summary.agent_count = agents.length;
  manifest.summary.codex_execution = false;
  await writeJson(manifestPath, manifest);

  const session = await createAppServerRunSession({
    repoRoot,
    runRoot: run.runRoot,
    runId: run.runId
  });
  const agentOutputs = [];
  try {
    for (const agent of agents) {
      const completed = session.waitForNotification("turn/completed");
      const thread = await session.createThreadForRole(agent.role, loaded.data.id);
      await session.startTurn({
        threadId: thread.thread.id,
        role: agent.role,
        input: `Produce ${artifactForRole(agent)} for ${loaded.data.id}.`
      });
      await completed;
      agent.thread_id = thread.thread.id;
      const output = {
        agent_id: agent.agent_id,
        role: agent.role,
        thread_id: agent.thread_id,
        artifact: artifactForRole(agent),
        status: "completed",
        output_mode: "typed_artifacts"
      };
      agentOutputs.push(output);
      await writeJson(path.join(run.runRoot, "artifacts", "agents", `${agent.agent_id}.json`), output);
    }
    await session.drain();
  } finally {
    await session.stop();
  }

  const plan = {
    run_id: run.runId,
    objective_id: loaded.data.id,
    agents,
    handoffs,
    outputs: agentOutputs
  };
  await writeJson(path.join(run.runRoot, "artifacts", "multi_agent_plan.json"), plan);

  const evidence = await readJson(path.join(run.runRoot, "evidence.json"));
  const claims = await readJson(path.join(run.runRoot, "claims.json"));
  const planHash = await sha256File(path.join(run.runRoot, "artifacts", "multi_agent_plan.json"));
  const eventLogHash = await sha256File(path.join(run.runRoot, "logs", "appserver-events.jsonl"));
  evidence.push({
    evidence_id: "evidence_multi_agent_001",
    run_id: run.runId,
    type: "artifact",
    summary: "Multi-agent fixture produced one typed artifact per role with separate app-server threads.",
    uri: "artifacts/multi_agent_plan.json",
    hash: planHash,
    created_at: new Date().toISOString(),
    producer: "multi-agent-orchestrator",
    strength: "medium"
  });
  evidence.push({
    evidence_id: "evidence_multi_agent_events_001",
    run_id: run.runId,
    type: "log",
    summary: "App-server shim event stream captured multi-agent thread and turn notifications.",
    uri: "logs/appserver-events.jsonl",
    hash: eventLogHash,
    created_at: new Date().toISOString(),
    producer: "arl-codexd-shim",
    strength: "medium"
  });
  claims.push({
    claim_id: "claim_multi_agent_001",
    run_id: run.runId,
    text: "The multi-agent fixture assigned each configured role a separate app-server thread and typed artifact.",
    status: "supported",
    evidence_ids: ["evidence_multi_agent_001", "evidence_multi_agent_events_001"],
    limitations: ["This is a deterministic fixture using the local app-server shim, not independent model-backed agents."],
    created_at: new Date().toISOString(),
    created_by: "multi-agent-orchestrator"
  });

  const verification = await refreshRunArtifacts({
    runRoot: run.runRoot,
    runId: run.runId,
    objective: loaded.data,
    manifest,
    evidence,
    claims
  });

  return {
    ...run,
    manifest,
    agents,
    handoffs,
    verification
  };
}
