import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import {
  computeEvidenceHealth,
  createEvidenceCandidate,
  isPathInside,
  mapCodexEvent,
  parseCodexJsonl,
  promoteEvidenceCandidates,
  redactSecrets,
  validateApprovalDecision,
  validateCommandPolicy,
  validateMcpPolicy,
  validateNetworkPolicy,
  validateToolPolicy
} from "../packages/core/src/index.mjs";
import { sha256File } from "../packages/core/src/fs-utils.mjs";

test("evidence health preserves unknowns and validates hashes", async () => {
  const tmp = await mkdtemp(path.join(os.tmpdir(), "arl-evidence-"));
  try {
    await writeFile(path.join(tmp, "artifact.txt"), "ok", "utf8");
    const hash = await sha256File(path.join(tmp, "artifact.txt"));
    const health = await computeEvidenceHealth({
      runRoot: tmp,
      evidence: [{ evidence_id: "e1", uri: "artifact.txt", hash, strength: "strong" }],
      claims: [
        { claim_id: "c1", status: "supported", evidence_ids: ["e1"] },
        { claim_id: "c2", status: "unknown", evidence_ids: [] }
      ]
    });
    assert.equal(health.label, "healthy");
    assert.equal(health.counts.unknown_claims, 1);
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
});

test("Codex JSONL parser and event mapper preserve raw payload", () => {
  const events = parseCodexJsonl('{"type":"thread.started","thread_id":"t1"}\n{"type":"command.completed","command":"npm test","uri":"logs/npm-test.txt"}\n');
  assert.equal(events.length, 2);
  const mapped = mapCodexEvent(events[0], "run_1", 1);
  assert.equal(mapped.type, "runtime.thread_started");
  assert.equal(mapped.payload.thread_id, "t1");
  const command = mapCodexEvent(events[1], "run_1", 2);
  assert.equal(command.evidence_candidate.type, "test_result");
  assert.equal(command.evidence_candidate.candidate_kind, "test_result");
  assert.equal(command.evidence_candidate.uri, "logs/npm-test.txt");
});

test("runtime evidence candidate classification covers artifact categories", () => {
  const cases = [
    [{ type: "file.change", path: "src/app.js" }, "artifact", "file_change"],
    [{ type: "command.completed", command: "node script.js", stdout: "ok" }, "command_output", "command_output"],
    [{ type: "command.completed", command: "cargo test" }, "test_result", "test_result"],
    [{ type: "agent.final_message", uri: "artifacts/final-message.md" }, "codex_final_message", "agent_final_message"],
    [{ method: "mcp/tool/result", result: "ok" }, "codex_item", "mcp_tool_call_result"]
  ];
  for (const [event, expectedType, expectedKind] of cases) {
    const candidate = createEvidenceCandidate({ runId: "run_1", sequence: 3, producer: "codex", event });
    assert.equal(candidate.type, expectedType);
    assert.equal(candidate.candidate_kind, expectedKind);
  }
});

test("evidence candidate promotion requires an existing run artifact", async () => {
  const tmp = await mkdtemp(path.join(os.tmpdir(), "arl-evidence-promote-"));
  try {
    await writeFile(path.join(tmp, "artifact.txt"), "candidate evidence", "utf8");
    const evidence = [];
    const promoted = await promoteEvidenceCandidates({
      runRoot: tmp,
      evidence,
      events: [
        {
          evidence_candidate: {
            evidence_id: "candidate_000001",
            run_id: "run_1",
            type: "artifact",
            summary: "file change candidate from runtime event",
            uri: "artifact.txt",
            producer: "codex",
            strength: "weak"
          }
        },
        {
          evidence_candidate: {
            evidence_id: "candidate_000002",
            run_id: "run_1",
            type: "artifact",
            summary: "escaped candidate",
            uri: "../outside.txt",
            producer: "codex",
            strength: "weak"
          }
        }
      ]
    });
    assert.equal(promoted.length, 1);
    assert.equal(evidence[0].evidence_id, "evidence_candidate_000001");
    assert.equal(evidence[0].uri, "artifact.txt");
    assert.ok(evidence[0].hash.startsWith("sha256:"));
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
});

test("permission policy blocks path escapes and denied commands", () => {
  assert.equal(isPathInside("workspace", "src/index.ts"), true);
  assert.equal(isPathInside("workspace", "../outside.txt"), false);
  const policy = { commands: { allow: ["node"], deny: ["rm -rf"] } };
  assert.equal(validateCommandPolicy("node --version", policy).allowed, true);
  assert.equal(validateCommandPolicy("rm -rf .", policy).allowed, false);
});

test("network policy enforces explicit allowlists", () => {
  const disabled = { network: { mode: "none", allowlist: [] } };
  assert.equal(validateNetworkPolicy("https://openrouter.ai/api/v1/chat/completions", disabled).allowed, false);

  const allowlisted = { network: { mode: "allowlist", allowlist: ["https://openrouter.ai"] } };
  assert.equal(validateNetworkPolicy("https://openrouter.ai/api/v1/chat/completions", allowlisted).allowed, true);
  assert.equal(validateNetworkPolicy("https://example.com", allowlisted).allowed, false);
});

test("approval policy rejects bypass decisions", () => {
  assert.equal(validateApprovalDecision("approve_once").allowed, true);
  assert.equal(validateApprovalDecision("approve_always_global").allowed, false);
});

test("MCP and tool policy require explicit permission manifests", () => {
  const disabled = {
    mcp: { enabled: false, allowed_servers: [], require_approval: true },
    tools: { allow: [], deny: [], require_manifests: true }
  };
  assert.equal(validateMcpPolicy({ server: "docs", approved: true }, disabled).allowed, false);
  assert.equal(validateToolPolicy({ tool_id: "search", permission_manifest_present: true }, disabled).allowed, false);

  const allowlisted = {
    mcp: { enabled: true, allowed_servers: ["docs"], require_approval: true },
    tools: { allow: ["search"], deny: ["shell"], require_manifests: true }
  };
  assert.equal(validateMcpPolicy({ server: "docs", approved: false }, allowlisted).allowed, false);
  assert.equal(validateMcpPolicy({ server: "docs", approved: true }, allowlisted).allowed, true);
  assert.equal(validateToolPolicy({ tool_id: "search", permission_manifest_present: false }, allowlisted).allowed, false);
  assert.equal(validateToolPolicy({ tool_id: "search", permission_manifest_present: true }, allowlisted).allowed, true);
  assert.equal(validateToolPolicy({ tool_id: "shell", permission_manifest_present: true }, allowlisted).allowed, false);
});

test("secret redaction removes known environment values", () => {
  process.env.ARL_TEST_SECRET = "secret-value";
  assert.equal(redactSecrets("token=secret-value", ["ARL_TEST_SECRET"]), "token=[REDACTED]");
});
