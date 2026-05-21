import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import os from "node:os";
import {
  createBundleManifest,
  createDryRunFolder,
  evaluatePromptRun,
  loadObjective,
  loadPromptTemplate,
  promoteTool,
  proposeTool,
  registerPromptTemplate,
  validateBundle,
  validateLedgerIntegrity,
  validateDomainPack
} from "../packages/core/src/index.mjs";
import { queueApprovalRequest, listApprovalRequests } from "../services/orchestrator/src/approval-store.mjs";

const repoRoot = process.cwd();

test("prompt registry stores immutable prompt versions and eval metrics", async () => {
  const tmp = await mkdtemp(path.join(os.tmpdir(), "arl-prompts-"));
  try {
    const prompt = await registerPromptTemplate({
      registryRoot: tmp,
      promptId: "planner",
      version: "0.1.0",
      role: "Planner",
      template: "Plan with evidence."
    });
    const loaded = await loadPromptTemplate(tmp, "planner", "0.1.0");
    assert.equal(loaded.hash, prompt.hash);
    const metrics = evaluatePromptRun({
      claims: [{ status: "supported", evidence_ids: ["e1"] }],
      evidence: [{ evidence_id: "e1" }]
    });
    assert.equal(metrics.unsupported_claim_rate, 0);
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
});

test("Tool Forge blocks promotion until tests/docs/verifier approval exist", async () => {
  const tmp = await mkdtemp(path.join(os.tmpdir(), "arl-tools-"));
  try {
    await proposeTool({
      registryRoot: tmp,
      tool: {
        tool_id: "tool_1",
        name: "Fixture Tool",
        input_schema: {},
        output_schema: {},
        permission_manifest: {
          filesystem: { read_roots: [], write_roots: [], forbidden_roots: [] },
          network: { mode: "none", allowlist: [] },
          commands: { allow: [], deny: [] },
          secrets: { mode: "none", allowed_names: [] },
          mcp: { enabled: false, allowed_servers: [], require_approval: true },
          tools: { allow: [], deny: [], require_manifests: true }
        }
      }
    });
    const blocked = await promoteTool({ registryRoot: tmp, toolId: "tool_1" });
    assert.equal(blocked.promoted, false);
    assert.ok(blocked.missing.includes("tests"));
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
});

test("all domain packs can be loaded through core API", async () => {
  for (const domain of ["code", "ml", "quant", "security", "business", "rl", "simulation"]) {
    const result = await validateDomainPack(repoRoot, domain);
    assert.equal(result.valid, true, `${domain}: ${result.errors.join(", ")}`);
  }
});

test("reproducibility bundle manifest validates run artifacts", async () => {
  const loaded = await loadObjective(path.join(repoRoot, "examples", "objectives", "code-bugfix.yaml"));
  const run = await createDryRunFolder({
    objective: loaded.data,
    objectiveRaw: loaded.raw,
    repoRoot,
    runId: "test-bundle"
  });
  try {
    const manifest = await createBundleManifest(run.runRoot);
    assert.equal(manifest.replay.mode, "read_only_inspection");
    assert.equal(manifest.replay.starts_agents, false);
    assert.equal(manifest.runtime_versions.kind, "dry_run");
    assert.equal(manifest.unknowns_failures.not_tested_claims, 1);
    assert.ok(manifest.non_replayable.some((item) => item.includes("read-only artifact")));
    assert.ok(manifest.files.includes("reproduction.md"));
    assert.ok(manifest.hashes["reproduction.md"].startsWith("sha256:"));
    const reproduction = await readFile(path.join(run.runRoot, "reproduction.md"), "utf8");
    assert.match(reproduction, /read-only inspection mode/);
    assert.match(reproduction, /Unknowns And Failures/);
    const validation = await validateBundle(run.runRoot);
    assert.equal(validation.valid, true, validation.errors.join(", "));
    const ledger = await validateLedgerIntegrity(run.runRoot);
    assert.equal(ledger.valid, true, ledger.errors.join(", "));
  } finally {
    await rm(run.runRoot, { recursive: true, force: true });
  }
});

test("CLI bundle, replay, and report commands inspect a run without agents", async () => {
  const loaded = await loadObjective(path.join(repoRoot, "examples", "objectives", "code-bugfix.yaml"));
  const run = await createDryRunFolder({
    objective: loaded.data,
    objectiveRaw: loaded.raw,
    repoRoot,
    runId: "test-cli-bundle"
  });
  try {
    const cli = path.join(repoRoot, "packages", "cli", "src", "arl.mjs");
    const create = spawnSync(process.execPath, [cli, "bundle", "create", "test-cli-bundle"], { encoding: "utf8" });
    assert.equal(create.status, 0, create.stderr);
    assert.match(create.stdout, /bundle_manifest=/);
    const bundleManifest = JSON.parse(await readFile(path.join(run.runRoot, "bundle_manifest.json"), "utf8"));
    assert.equal(bundleManifest.replay.mode, "read_only_inspection");
    assert.equal(bundleManifest.runtime_versions.arl_patchset, "0.1.0");
    assert.equal(bundleManifest.unknowns_failures.not_tested_claims, 1);

    const validate = spawnSync(process.execPath, [cli, "bundle", "validate", "test-cli-bundle"], { encoding: "utf8" });
    assert.equal(validate.status, 0, validate.stderr);
    assert.match(validate.stdout, /valid=true/);

    const replay = spawnSync(process.execPath, [cli, "runs", "replay", "test-cli-bundle"], { encoding: "utf8" });
    assert.equal(replay.status, 0, replay.stderr);
    assert.match(replay.stdout, /verifier=passed/);
    assert.match(replay.stdout, /ledger=valid/);

    const report = spawnSync(process.execPath, [cli, "report", "open", "test-cli-bundle"], { encoding: "utf8" });
    assert.equal(report.status, 0, report.stderr);
    assert.match(report.stdout, /report_path=/);
  } finally {
    await rm(run.runRoot, { recursive: true, force: true });
  }
});

test("CLI approval commands list pending requests and write decisions", async () => {
  const approval = await queueApprovalRequest(repoRoot, {
    runId: "cli-approval-test-run",
    agentId: "agent_cli",
    action: "execute_command",
    command: "npm test",
    riskLevel: "low",
    reason: "cli approval fixture"
  });
  try {
    const cli = path.join(repoRoot, "packages", "cli", "src", "arl.mjs");
    const listed = spawnSync(process.execPath, [cli, "approvals", "list", "--pending"], { encoding: "utf8" });
    assert.equal(listed.status, 0, listed.stderr);
    assert.ok(listed.stdout.includes(approval.approval_id));

    const responded = spawnSync(process.execPath, [cli, "approvals", "respond", approval.approval_id, "deny", "test"], { encoding: "utf8" });
    assert.equal(responded.status, 0, responded.stderr);
    assert.match(responded.stdout, /status=deny/);
  } finally {
    const approvals = await listApprovalRequests(repoRoot);
    const remaining = approvals.filter((item) => item.approval_id !== approval.approval_id);
    const { writeJson } = await import("../packages/core/src/fs-utils.mjs");
    await writeJson(path.join(repoRoot, ".arl", "approvals", "queue.json"), remaining);
  }
});
