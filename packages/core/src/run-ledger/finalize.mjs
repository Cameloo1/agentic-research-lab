import path from "node:path";
import { computeEvidenceHealth, promoteEvidenceCandidates } from "../evidence/index.mjs";
import { buildReport } from "../reports/report-builder.mjs";
import { buildResearchGraph } from "../research-graph/index.mjs";
import { verifyRun } from "../verifier/index.mjs";
import { pathExists, readJson, readText, sha256File, walkFiles, writeJson, writeText } from "../fs-utils.mjs";

async function readJsonlIfPresent(filePath) {
  if (!(await pathExists(filePath))) return [];
  const text = await readText(filePath);
  return text
    .split(/\r?\n/)
    .filter((line) => line.trim().length > 0)
    .map((line) => JSON.parse(line));
}

export async function refreshRunArtifacts({ runRoot, objective, manifest = null }) {
  const runManifest = manifest ?? await readJson(path.join(runRoot, "manifest.json"));
  const claims = await readJson(path.join(runRoot, "claims.json"));
  const evidence = await readJson(path.join(runRoot, "evidence.json"));
  const candidateEvents = [
    ...(await readJsonlIfPresent(path.join(runRoot, "logs", "codex-events.jsonl"))),
    ...(await readJsonlIfPresent(path.join(runRoot, "logs", "appserver-events.jsonl"))),
    ...(await readJsonlIfPresent(path.join(runRoot, "events.jsonl")))
  ];
  const promoted = await promoteEvidenceCandidates({ runRoot, events: candidateEvents, evidence });
  if (promoted.length > 0) {
    await writeJson(path.join(runRoot, "evidence.json"), evidence);
  }
  const hypotheses = await readJson(path.join(runRoot, "artifacts", "hypotheses.json"));
  const experimentPlan = await readJson(path.join(runRoot, "artifacts", "experiment_plan.json"));
  const evidenceHealth = await computeEvidenceHealth({ claims, evidence, runRoot });
  const verifierReport = await verifyRun(runRoot);
  const report = buildReport({
    objective,
    manifest: runManifest,
    hypotheses,
    experimentPlan,
    claims,
    evidence,
    evidenceHealth,
    verifierReport
  });
  await writeText(path.join(runRoot, "report.md"), report);
  await writeJson(path.join(runRoot, "research_graph.json"), buildResearchGraph({
    objective,
    manifest: runManifest,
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
