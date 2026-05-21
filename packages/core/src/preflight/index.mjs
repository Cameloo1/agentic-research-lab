import path from "node:path";
import { spawnSync } from "node:child_process";
import { readdir } from "node:fs/promises";
import { pathExists, readJson, readText } from "../fs-utils.mjs";
import { verifyLocalReleasePackage } from "../release/index.mjs";
import { computeEvidenceHealth } from "../evidence/index.mjs";

const OPENROUTER_LIVE_SMOKE = {
  objective_path: "examples/objectives/code-bugfix-openrouter-smoke.yaml",
  model: "openai/gpt-5.4-mini",
  endpoint: "https://openrouter.ai/api/v1/chat/completions",
  command: "node .\\packages\\cli\\src\\arl.mjs run --runtime openrouter .\\examples\\objectives\\code-bugfix-openrouter-smoke.yaml --model openai/gpt-5.4-mini",
  helper_command: "powershell -NoProfile -ExecutionPolicy Bypass -File .\\scripts\\run-openrouter-smoke.ps1",
  approval_text:
    "Approve using .env.local OPENROUTER_API_KEY and sending examples/objectives/code-bugfix-openrouter-smoke.yaml objective data to OpenRouter model openai/gpt-5.4-mini."
};

function parseEnvKeys(content) {
  const keys = new Set();
  for (const line of content.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const separator = trimmed.indexOf("=");
    if (separator === -1) continue;
    const key = trimmed.slice(0, separator).trim();
    if (key) keys.add(key);
  }
  return keys;
}

async function hasEnvFileKey(repoRoot, key) {
  for (const name of [".env.local", ".env"]) {
    const envPath = path.join(repoRoot, name);
    if (!(await pathExists(envPath))) continue;
    const keys = parseEnvKeys(await readText(envPath));
    if (keys.has(key)) return true;
  }
  return false;
}

function listCurrentUserCodeSigningThumbprints({ run = spawnSync } = {}) {
  if (process.platform !== "win32") {
    return { available: false, thumbprints: [], error: "not_windows" };
  }
  const command = [
    "Get-ChildItem Cert:\\CurrentUser\\My -CodeSigningCert -ErrorAction SilentlyContinue",
    "Where-Object { $_.HasPrivateKey }",
    "ForEach-Object { $_.Thumbprint }"
  ].join(" | ");
  const result = run("powershell", ["-NoProfile", "-Command", command], { encoding: "utf8" });
  if (result.status !== 0) {
    return {
      available: false,
      thumbprints: [],
      error: (result.stderr || result.stdout || "certificate query failed").trim()
    };
  }
  const thumbprints = result.stdout
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  return { available: true, thumbprints, error: null };
}

function isLiveOpenRouterEndpoint(endpoint) {
  try {
    return new URL(endpoint).hostname === "openrouter.ai";
  } catch {
    return false;
  }
}

async function findLatestOpenRouterLiveSmoke(repoRoot) {
  const runsRoot = path.join(repoRoot, ".arl", "runs");
  if (!(await pathExists(runsRoot))) return null;
  const runs = await readdir(runsRoot);
  const matches = [];
  for (const runId of runs) {
    const runRoot = path.join(runsRoot, runId);
    const manifestPath = path.join(runRoot, "manifest.json");
    if (!(await pathExists(manifestPath))) continue;
    let manifest;
    try {
      manifest = await readJson(manifestPath);
    } catch {
      continue;
    }
    const endpoint = manifest.runtime?.openrouter_endpoint;
    const httpStatus = manifest.summary?.openrouter_http_status;
    const requiredArtifacts = [
      "logs/openrouter-request.json",
      "logs/openrouter-response.json",
      "artifacts/final-message.md",
      "claims.json",
      "evidence.json"
    ];
    if (
      !["openrouter_model", "openrouter_single_agent"].includes(manifest.runtime?.kind) ||
      manifest.summary?.model_execution !== true ||
      !isLiveOpenRouterEndpoint(endpoint) ||
      httpStatus < 200 ||
      httpStatus >= 300
    ) {
      continue;
    }
    let requiredArtifactsPresent = true;
    for (const artifact of requiredArtifacts) {
      if (!(await pathExists(path.join(runRoot, artifact)))) {
        requiredArtifactsPresent = false;
        break;
      }
    }
    if (!requiredArtifactsPresent) continue;
    const claims = await readJson(path.join(runRoot, "claims.json"));
    const evidence = await readJson(path.join(runRoot, "evidence.json"));
    const health = await computeEvidenceHealth({ claims, evidence, runRoot });
    if (health.label === "invalid") continue;
    const verifierPath = path.join(runRoot, "verifier_report.json");
    const verifier = (await pathExists(verifierPath)) ? await readJson(verifierPath) : { status: "missing" };
    if (verifier.status === "failed") continue;
    matches.push({
      run_id: runId,
      model: manifest.runtime.openrouter_model ?? null,
      endpoint,
      http_status: httpStatus,
      verifier_status: verifier.status,
      completed_at: manifest.updated_at ?? manifest.created_at ?? ""
    });
  }
  matches.sort((left, right) => String(right.completed_at).localeCompare(String(left.completed_at)));
  return matches[0] ?? null;
}

export async function checkPreflight({ repoRoot, releaseRoot, runCommand } = {}) {
  const root = path.resolve(repoRoot ?? process.cwd());
  const release = path.resolve(
    root,
    releaseRoot ?? path.join("dist", "autoresearch-lab-0.1.0")
  );

  const releaseExists = await pathExists(release);
  const releaseVerification = releaseExists
    ? await verifyLocalReleasePackage({ releaseRoot: release })
    : null;
  const certs = listCurrentUserCodeSigningThumbprints({ run: runCommand ?? spawnSync });
  const openRouterKeyConfigured =
    Boolean(process.env.OPENROUTER_API_KEY) || (await hasEnvFileKey(root, "OPENROUTER_API_KEY"));
  const openRouterLiveSmoke = await findLatestOpenRouterLiveSmoke(root);

  return {
    release: {
      path: release,
      exists: releaseExists,
      verified: releaseVerification?.valid ?? false,
      checked_files: releaseVerification?.checked_files ?? 0,
      signing_status: releaseVerification?.signing?.status ?? "missing"
    },
    signing: {
      required_for_local_dev: false,
      ready: certs.available && certs.thumbprints.length > 0,
      cert_store_available: certs.available,
      certificate_count: certs.thumbprints.length,
      status: certs.available && certs.thumbprints.length > 0 ? "ready" : "blocked",
      reason:
        certs.available && certs.thumbprints.length > 0
          ? null
          : certs.error ?? "no CurrentUser code-signing certificate with private key"
    },
    openrouter_live_smoke: {
      key_configured: openRouterKeyConfigured,
      approval_required: !openRouterLiveSmoke,
      ready: Boolean(openRouterLiveSmoke),
      required_objective_path: OPENROUTER_LIVE_SMOKE.objective_path,
      required_model: OPENROUTER_LIVE_SMOKE.model,
      required_endpoint: OPENROUTER_LIVE_SMOKE.endpoint,
      approval_command: OPENROUTER_LIVE_SMOKE.command,
      helper_command: OPENROUTER_LIVE_SMOKE.helper_command,
      approval_text: OPENROUTER_LIVE_SMOKE.approval_text,
      status: openRouterLiveSmoke
        ? "ready"
        : openRouterKeyConfigured
          ? "blocked_by_explicit_approval"
          : "missing_key",
      latest_run: openRouterLiveSmoke,
      reason: openRouterLiveSmoke
        ? `live OpenRouter smoke recorded in ${openRouterLiveSmoke.run_id}`
        : openRouterKeyConfigured
          ? "OPENROUTER_API_KEY is configured, but the live third-party call still requires explicit user approval in the visible chat"
          : "OPENROUTER_API_KEY is not configured in the environment or local env files"
    }
  };
}
