import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { mkdtemp, cp, rm } from "node:fs/promises";
import os from "node:os";
import { spawnSync } from "node:child_process";
import { createDryRunFolder, loadObjective, readJson, validateWithSchema, verifyRun } from "../packages/core/src/index.mjs";

const repoRoot = process.cwd();

test("dry-run creates complete run folder with evidence-linked report", async () => {
  const loaded = await loadObjective(path.join(repoRoot, "examples", "objectives", "code-bugfix.yaml"));
  const result = await createDryRunFolder({
    objective: loaded.data,
    objectiveRaw: loaded.raw,
    repoRoot,
    runId: "test-dry-run"
  });
  try {
    const manifest = await readJson(path.join(result.runRoot, "manifest.json"));
    const claims = await readJson(path.join(result.runRoot, "claims.json"));
    const evidence = await readJson(path.join(result.runRoot, "evidence.json"));
    const verifier = await readJson(path.join(result.runRoot, "verifier_report.json"));
    assert.equal(manifest.runtime.kind, "dry_run");
    assert.equal(manifest.summary.codex_execution, false);
    assert.equal(claims.some((claim) => claim.status === "not_tested"), true);
    assert.equal(evidence.length >= 1, true);
    assert.equal(verifier.status, "passed");
    const manifestValidation = await validateWithSchema(manifest, path.join(repoRoot, "schemas", "run-manifest.schema.json"));
    assert.equal(manifestValidation.valid, true, manifestValidation.errors.join(", "));
  } finally {
    await rm(result.runRoot, { recursive: true, force: true });
  }
});

test("arl CLI validates and runs dry-run objective", async () => {
  const cli = path.join(repoRoot, "packages", "cli", "src", "arl.mjs");
  const validation = spawnSync("node", [cli, "objective", "validate", "examples/objectives/code-bugfix.yaml"], {
    cwd: repoRoot,
    encoding: "utf8"
  });
  assert.equal(validation.status, 0, validation.stderr);

  const run = spawnSync("node", [cli, "run", "--dry-run", "examples/objectives/code-bugfix.yaml"], {
    cwd: repoRoot,
    encoding: "utf8"
  });
  assert.equal(run.status, 0, run.stderr);
  assert.match(run.stdout, /evidence_health=/);
});

test("arl CLI can cancel a run and persist cancellation event", async () => {
  const cli = path.join(repoRoot, "packages", "cli", "src", "arl.mjs");
  const run = spawnSync("node", [cli, "run", "--dry-run", "examples/objectives/code-bugfix.yaml"], {
    cwd: repoRoot,
    encoding: "utf8"
  });
  assert.equal(run.status, 0, run.stderr);
  const runId = run.stdout.match(/run_id=(.+)/)?.[1]?.trim();
  assert.ok(runId);
  const runRoot = path.join(repoRoot, ".arl", "runs", runId);
  try {
    const cancel = spawnSync("node", [cli, "runs", "cancel", runId, "test cancellation"], {
      cwd: repoRoot,
      encoding: "utf8"
    });
    assert.equal(cancel.status, 0, cancel.stderr);
    const manifest = await readJson(path.join(runRoot, "manifest.json"));
    assert.equal(manifest.status, "cancelled");
    const events = await import("../packages/core/src/fs-utils.mjs").then(({ readText }) => readText(path.join(runRoot, "events.jsonl")));
    assert.ok(events.includes("run.cancelled"));
  } finally {
    await rm(runRoot, { recursive: true, force: true });
  }
});

test("verifier fails unsupported supported-claims", async () => {
  const tmp = await mkdtemp(path.join(os.tmpdir(), "arl-verifier-"));
  try {
    await cp(path.join(repoRoot, "examples", "runs", "dry-run.example"), tmp, { recursive: true });
    const claimsPath = path.join(tmp, "claims.json");
    const claims = await readJson(claimsPath);
    claims[0].evidence_ids = [];
    await import("../packages/core/src/fs-utils.mjs").then(({ writeJson }) => writeJson(claimsPath, claims));
    const report = await verifyRun(tmp);
    assert.equal(report.status, "failed");
    assert.deepEqual(report.unsupported_claims, ["claim_001"]);
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
});
