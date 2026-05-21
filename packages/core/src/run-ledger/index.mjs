import os from "node:os";
import path from "node:path";
import { appendJsonl, ensureDir, sha256File, walkFiles, writeJson, writeText } from "../fs-utils.mjs";
import { buildReport } from "../reports/report-builder.mjs";
import { computeEvidenceHealth } from "../evidence/index.mjs";
import { verifyRun } from "../verifier/index.mjs";
import { buildResearchGraph } from "../research-graph/index.mjs";

let runSequence = 0;

export function generateRunId(objective, date = new Date()) {
  const timestamp = date.toISOString().replace(/[-:]/g, "").replace(".", "");
  runSequence += 1;
  const processTag = `${process.pid.toString(36)}${runSequence.toString(36)}`;
  return `${timestamp}-${processTag}-${objective.id}`;
}

function event(runId, sequence, type, producer, payload = {}) {
  return {
    event_id: `event_${String(sequence).padStart(6, "0")}`,
    run_id: runId,
    sequence,
    timestamp: new Date().toISOString(),
    type,
    producer,
    payload
  };
}

export async function createDryRunFolder({ objective, objectiveRaw, repoRoot = process.cwd(), runId = generateRunId(objective) }) {
  const runRoot = path.join(repoRoot, ".arl", "runs", runId);
  const workspaceRoot = path.join(runRoot, "workspace");
  const artifactsRoot = path.join(runRoot, "artifacts");
  const logsRoot = path.join(runRoot, "logs");
  await ensureDir(workspaceRoot);
  await ensureDir(artifactsRoot);
  await ensureDir(logsRoot);

  await writeText(path.join(runRoot, "objective.yaml"), objectiveRaw);

  const manifest = {
    run_id: runId,
    objective_id: objective.id,
    status: "completed",
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
    runtime: {
      kind: "dry_run",
      codex_source: "none",
      codex_upstream_commit: "163eac9306e86b38c5ab3986eefd5fd3be616b06",
      arl_patchset: "0.1.0",
      app_server_protocol_version: "not_used"
    },
    workspace_root: path.relative(repoRoot, workspaceRoot).replaceAll("\\", "/"),
    run_root: path.relative(repoRoot, runRoot).replaceAll("\\", "/"),
    schema_version: "0.1.0",
    budgets: objective.budgets,
    system: {
      platform: process.platform,
      node: process.version,
      hostname: os.hostname()
    },
    summary: {
      dry_run: true,
      codex_execution: false,
      shell_execution: false
    }
  };
  await writeJson(path.join(runRoot, "manifest.json"), manifest);

  const hypotheses = [
    {
      hypothesis_id: "hypothesis_001",
      run_id: runId,
      text: `A constrained ${objective.domain} plan can be produced without real runtime execution.`,
      rationale: "Dry-run validates the Autoresearch contract and artifact graph first.",
      status: "proposed"
    }
  ];
  const experimentPlan = {
    plan_id: "experiment_plan_001",
    run_id: runId,
    hypothesis_ids: hypotheses.map((item) => item.hypothesis_id),
    steps: [
      "Validate objective contract against schema and policy.",
      "Provision isolated run folder.",
      "Generate typed dry-run artifacts.",
      "Compute evidence health.",
      "Run static verifier over produced artifacts."
    ],
    expected_artifacts: objective.required_outputs,
    risk_level: objective.risk_level
  };

  await writeJson(path.join(artifactsRoot, "hypotheses.json"), hypotheses);
  await writeJson(path.join(artifactsRoot, "experiment_plan.json"), experimentPlan);
  await writeText(path.join(artifactsRoot, "final-message.md"), "Dry-run completed. No Codex or shell execution occurred.\n");
  await writeText(path.join(runRoot, "codex-events.jsonl"), "");

  let sequence = 1;
  for (const item of [
    event(runId, sequence++, "objective.validated", "arl-core", { objective_id: objective.id }),
    event(runId, sequence++, "workspace.provisioned", "arl-core", { workspace_root: manifest.workspace_root }),
    event(runId, sequence++, "artifact.created", "arl-core", { uri: "artifacts/hypotheses.json" }),
    event(runId, sequence++, "artifact.created", "arl-core", { uri: "artifacts/experiment_plan.json" }),
    event(runId, sequence++, "runtime.turn_completed", "dry-run-adapter", { codex_execution: false })
  ]) {
    await appendJsonl(path.join(runRoot, "events.jsonl"), item);
  }

  const finalMessageHash = await sha256File(path.join(artifactsRoot, "final-message.md"));
  const evidence = [
    {
      evidence_id: "evidence_001",
      run_id: runId,
      type: "artifact",
      summary: "Dry-run final message artifact exists and is hashed.",
      uri: "artifacts/final-message.md",
      hash: finalMessageHash,
      created_at: new Date().toISOString(),
      producer: "dry-run-adapter",
      strength: "medium"
    }
  ];
  const claims = [
    {
      claim_id: "claim_001",
      run_id: runId,
      text: "The dry-run created a complete Autoresearch run folder without Codex execution.",
      status: "supported",
      evidence_ids: ["evidence_001"],
      limitations: ["This does not prove external or forked Codex runtime behavior."],
      created_at: new Date().toISOString(),
      created_by: "dry-run-adapter"
    },
    {
      claim_id: "claim_002",
      run_id: runId,
      text: "A future forked arl-codex runtime can execute the objective.",
      status: "not_tested",
      evidence_ids: [],
      limitations: ["Forked runtime is documented but not built in this phase."],
      created_at: new Date().toISOString(),
      created_by: "dry-run-adapter"
    }
  ];
  await writeJson(path.join(runRoot, "claims.json"), claims);
  await writeJson(path.join(runRoot, "evidence.json"), evidence);
  await writeText(path.join(runRoot, "report.md"), "Draft report pending verifier results.\n");

  const evidenceHealth = await computeEvidenceHealth({ claims, evidence, runRoot });
  const verifierReport = await verifyRun(runRoot);
  const report = buildReport({ objective, manifest, hypotheses, experimentPlan, claims, evidence, evidenceHealth, verifierReport });
  await writeText(path.join(runRoot, "report.md"), report);

  const graph = buildResearchGraph({ objective, manifest, hypotheses, experimentPlan, claims, evidence });
  await writeJson(path.join(runRoot, "research_graph.json"), graph);
  await writeJson(path.join(runRoot, "environment.json"), manifest.system);

  const hashes = {};
  for (const file of await walkFiles(runRoot)) {
    const relative = path.relative(runRoot, file).replaceAll("\\", "/");
    if (relative === "hashes.json") continue;
    hashes[relative] = await sha256File(file);
  }
  await writeJson(path.join(runRoot, "hashes.json"), hashes);

  return { runId, runRoot, manifest, evidenceHealth, verifierReport };
}
