import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import { checkPreflight } from "../packages/core/src/index.mjs";

const repoRoot = process.cwd();

test("preflight reports blockers without exposing local env values", async () => {
  const tmp = await mkdtemp(path.join(os.tmpdir(), "arl-preflight-"));
  try {
    await writeFile(
      path.join(tmp, ".env.local"),
      "OPENROUTER_API_KEY=secret-value-that-must-not-print\n",
      "utf8"
    );
    const result = await checkPreflight({
      repoRoot: tmp,
      releaseRoot: "missing-release",
      runCommand: () => ({ status: 0, stdout: "ABCDEF123456\n123456ABCDEF\n", stderr: "" })
    });

    assert.equal(result.release.exists, false);
    assert.equal(result.release.verified, false);
    assert.equal(result.release.signing_status, "missing");
    assert.equal(result.signing.required_for_local_dev, false);
    assert.equal(result.signing.ready, true);
    assert.equal(result.signing.certificate_count, 2);
    assert.equal(result.openrouter_live_smoke.key_configured, true);
    assert.equal(result.openrouter_live_smoke.status, "blocked_by_explicit_approval");
    assert.equal(result.openrouter_live_smoke.required_objective_path, "examples/objectives/code-bugfix-openrouter-smoke.yaml");
    assert.equal(result.openrouter_live_smoke.required_model, "openai/gpt-5.4-mini");
    assert.match(result.openrouter_live_smoke.approval_command, /code-bugfix-openrouter-smoke\.yaml/);
    assert.match(result.openrouter_live_smoke.helper_command, /run-openrouter-smoke\.ps1/);
    assert.match(result.openrouter_live_smoke.approval_text, /send.*OpenRouter model openai\/gpt-5\.4-mini/i);
    assert.equal(JSON.stringify(result).includes("secret-value-that-must-not-print"), false);
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
});

test("preflight recognizes a verified live OpenRouter smoke from the run ledger", async () => {
  const tmp = await mkdtemp(path.join(os.tmpdir(), "arl-preflight-live-"));
  try {
    await writeFile(path.join(tmp, ".env.local"), "OPENROUTER_API_KEY=test-key\n", "utf8");
    const fakeRun = path.join(tmp, ".arl", "runs", "fake-openrouter");
    const liveRun = path.join(tmp, ".arl", "runs", "live-openrouter");
    await mkdir(fakeRun, { recursive: true });
    await mkdir(liveRun, { recursive: true });
    await writeFile(path.join(fakeRun, "manifest.json"), JSON.stringify({
      updated_at: "2026-05-08T01:00:00.000Z",
      runtime: { kind: "openrouter_model", openrouter_endpoint: "http://127.0.0.1:9999/fake", openrouter_model: "fake/model" },
      summary: { model_execution: true, openrouter_http_status: 200 }
    }), "utf8");
    await writeFile(path.join(fakeRun, "verifier_report.json"), JSON.stringify({ status: "passed" }), "utf8");
    await writeFile(path.join(liveRun, "manifest.json"), JSON.stringify({
      updated_at: "2026-05-08T02:00:00.000Z",
      runtime: {
        kind: "openrouter_model",
        openrouter_endpoint: "https://openrouter.ai/api/v1/chat/completions",
        openrouter_model: "openai/gpt-5.4-mini"
      },
      summary: { model_execution: true, openrouter_http_status: 200 }
    }), "utf8");
    await mkdir(path.join(liveRun, "logs"), { recursive: true });
    await mkdir(path.join(liveRun, "artifacts"), { recursive: true });
    await writeFile(path.join(liveRun, "logs", "openrouter-request.json"), JSON.stringify({ endpoint: "https://openrouter.ai/api/v1/chat/completions" }), "utf8");
    await writeFile(path.join(liveRun, "logs", "openrouter-response.json"), JSON.stringify({ model: "openai/gpt-5.4-mini" }), "utf8");
    await writeFile(path.join(liveRun, "artifacts", "final-message.md"), "mock live smoke response\n", "utf8");
    await writeFile(path.join(liveRun, "evidence.json"), JSON.stringify([
      {
        evidence_id: "evidence_openrouter_response",
        run_id: "live-openrouter",
        type: "artifact",
        summary: "OpenRouter response persisted.",
        uri: "logs/openrouter-response.json",
        created_at: "2026-05-08T02:00:00.000Z",
        producer: "openrouter-adapter",
        strength: "medium"
      }
    ]), "utf8");
    await writeFile(path.join(liveRun, "claims.json"), JSON.stringify([
      {
        claim_id: "claim_openrouter_001",
        run_id: "live-openrouter",
        text: "OpenRouter live smoke completed.",
        status: "supported",
        evidence_ids: ["evidence_openrouter_response"],
        limitations: [],
        created_at: "2026-05-08T02:00:00.000Z",
        created_by: "test"
      }
    ]), "utf8");
    await writeFile(path.join(liveRun, "verifier_report.json"), JSON.stringify({ status: "passed" }), "utf8");

    const result = await checkPreflight({
      repoRoot: tmp,
      releaseRoot: "missing-release",
      runCommand: () => ({ status: 0, stdout: "", stderr: "" })
    });

    assert.equal(result.openrouter_live_smoke.status, "ready");
    assert.equal(result.openrouter_live_smoke.approval_required, false);
    assert.equal(result.openrouter_live_smoke.latest_run.run_id, "live-openrouter");
    assert.equal(result.openrouter_live_smoke.latest_run.model, "openai/gpt-5.4-mini");
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
});

test("preflight accepts OpenRouter single-agent live smoke artifacts", async () => {
  const tmp = await mkdtemp(path.join(os.tmpdir(), "arl-preflight-agent-live-"));
  try {
    await writeFile(path.join(tmp, ".env.local"), "OPENROUTER_API_KEY=test-key\n", "utf8");
    const runRoot = path.join(tmp, ".arl", "runs", "live-agent-openrouter");
    await mkdir(path.join(runRoot, "logs"), { recursive: true });
    await mkdir(path.join(runRoot, "artifacts"), { recursive: true });
    await writeFile(path.join(runRoot, "manifest.json"), JSON.stringify({
      updated_at: "2026-05-08T03:00:00.000Z",
      runtime: {
        kind: "openrouter_single_agent",
        openrouter_endpoint: "https://openrouter.ai/api/v1/chat/completions",
        openrouter_model: "openai/gpt-5.4-mini"
      },
      summary: { model_execution: true, openrouter_http_status: 200 }
    }), "utf8");
    await writeFile(path.join(runRoot, "logs", "openrouter-request.json"), JSON.stringify({ endpoint: "https://openrouter.ai/api/v1/chat/completions" }), "utf8");
    await writeFile(path.join(runRoot, "logs", "openrouter-response.json"), JSON.stringify({ model: "openai/gpt-5.4-mini" }), "utf8");
    await writeFile(path.join(runRoot, "artifacts", "final-message.md"), "mock agent live smoke response\n", "utf8");
    await writeFile(path.join(runRoot, "evidence.json"), JSON.stringify([
      {
        evidence_id: "evidence_openrouter_response",
        run_id: "live-agent-openrouter",
        type: "artifact",
        summary: "OpenRouter response persisted.",
        uri: "logs/openrouter-response.json",
        created_at: "2026-05-08T03:00:00.000Z",
        producer: "openrouter-agent-orchestrator",
        strength: "medium"
      }
    ]), "utf8");
    await writeFile(path.join(runRoot, "claims.json"), JSON.stringify([
      {
        claim_id: "claim_openrouter_001",
        run_id: "live-agent-openrouter",
        text: "OpenRouter single-agent live smoke completed.",
        status: "supported",
        evidence_ids: ["evidence_openrouter_response"],
        limitations: [],
        created_at: "2026-05-08T03:00:00.000Z",
        created_by: "test"
      }
    ]), "utf8");
    await writeFile(path.join(runRoot, "verifier_report.json"), JSON.stringify({ status: "passed" }), "utf8");

    const result = await checkPreflight({
      repoRoot: tmp,
      releaseRoot: "missing-release",
      runCommand: () => ({ status: 0, stdout: "", stderr: "" })
    });

    assert.equal(result.openrouter_live_smoke.status, "ready");
    assert.equal(result.openrouter_live_smoke.latest_run.run_id, "live-agent-openrouter");
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
});

test("arl preflight prints stable machine-readable status lines", async () => {
  const secret = "arl-cli-preflight-secret";
  const tmp = await mkdtemp(path.join(os.tmpdir(), "arl-cli-preflight-"));
  try {
    const result = spawnSync(process.execPath, [
      path.join(repoRoot, "packages", "cli", "src", "arl.mjs"),
      "preflight",
      "--release-root",
      "missing-preflight-release"
    ], {
      cwd: tmp,
      encoding: "utf8",
      env: { ...process.env, OPENROUTER_API_KEY: secret }
    });

    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /release_exists=false/);
    assert.match(result.stdout, /release_verified=false/);
    assert.match(result.stdout, /release_signing=missing/);
    assert.match(result.stdout, /release_signing_required_for_local_dev=false/);
    assert.match(result.stdout, /openrouter_key_configured=true/);
    assert.match(result.stdout, /openrouter_live_smoke_status=blocked_by_explicit_approval/);
    assert.match(result.stdout, /openrouter_live_smoke_objective=examples\/objectives\/code-bugfix-openrouter-smoke.yaml/);
    assert.match(result.stdout, /openrouter_live_smoke_command=node \.\\packages\\cli\\src\\arl.mjs run --runtime openrouter/);
    assert.match(result.stdout, /openrouter_live_smoke_helper_command=powershell -NoProfile -ExecutionPolicy Bypass -File \.\\scripts\\run-openrouter-smoke\.ps1/);
    assert.match(result.stdout, /openrouter_live_smoke_approval_text=Approve using \.env.local OPENROUTER_API_KEY/);
    assert.match(result.stdout, /overall_status=blocked/);
    assert.equal(result.stdout.includes(secret), false);
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
});
