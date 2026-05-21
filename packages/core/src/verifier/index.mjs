import path from "node:path";
import { pathExists, readJson, writeJson } from "../fs-utils.mjs";
import { computeEvidenceHealth } from "../evidence/index.mjs";

export async function verifyRun(runRoot) {
  const claims = await readJson(path.join(runRoot, "claims.json"));
  const evidence = await readJson(path.join(runRoot, "evidence.json"));
  const manifest = await readJson(path.join(runRoot, "manifest.json"));
  const required = [
    "objective.yaml",
    "manifest.json",
    "events.jsonl",
    "codex-events.jsonl",
    "claims.json",
    "evidence.json",
    "report.md",
    "artifacts/hypotheses.json",
    "artifacts/experiment_plan.json",
    "artifacts/final-message.md"
  ];
  const missingArtifacts = [];
  for (const file of required) {
    if (!(await pathExists(path.join(runRoot, file)))) missingArtifacts.push(file);
  }
  const health = await computeEvidenceHealth({ claims, evidence, runRoot });
  const unsupportedClaims = health.issues
    .filter((issue) => issue.kind === "unsupported_supported_claim")
    .map((issue) => issue.claim_id);
  const status = missingArtifacts.length > 0 || unsupportedClaims.length > 0 || health.label === "invalid"
    ? "failed"
    : health.label === "healthy"
      ? "passed"
      : "needs_review";
  const report = {
    run_id: manifest.run_id,
    status,
    checked_at: new Date().toISOString(),
    checks: [
      { id: "required-files", status: missingArtifacts.length === 0 ? "passed" : "failed" },
      { id: "evidence-health", status: health.label }
    ],
    unsupported_claims: unsupportedClaims,
    missing_artifacts: missingArtifacts,
    limitations: ["Dry-run verifier does not execute external commands."]
  };
  await writeJson(path.join(runRoot, "verifier_report.json"), report);
  return report;
}

