import path from "node:path";
import { pathExists, readJson, readText, sha256File, walkFiles, writeJson, writeText } from "../fs-utils.mjs";

async function readOptionalJson(filePath, fallback) {
  if (!(await pathExists(filePath))) return fallback;
  return readJson(filePath);
}

function countClaims(claims) {
  const counts = {
    total_claims: claims.length,
    unknown_claims: 0,
    not_tested_claims: 0,
    contradicted_claims: 0,
    supported_claims: 0
  };
  for (const claim of claims) {
    if (claim.status === "unknown") counts.unknown_claims += 1;
    if (claim.status === "not_tested") counts.not_tested_claims += 1;
    if (claim.status === "contradicted") counts.contradicted_claims += 1;
    if (claim.status === "supported") counts.supported_claims += 1;
  }
  return counts;
}

function nonReplayableItems(manifest, verifierReport) {
  const items = [];
  if (manifest?.summary?.codex_execution === false) {
    items.push("No Codex/model turn was executed; replay is limited to read-only artifact and ledger inspection.");
  }
  if (manifest?.summary?.shell_execution === false) {
    items.push("No shell commands were executed; bundle replay does not synthesize command output.");
  }
  if (manifest?.summary?.model_execution === true) {
    items.push("External model calls are not re-executed by bundle replay; inspect captured request/response artifacts.");
  }
  for (const limitation of verifierReport?.limitations ?? []) {
    items.push(limitation);
  }
  return [...new Set(items)];
}

function reproductionText(summary) {
  return `# Reproduction

This bundle is replayed in read-only inspection mode. It must not start agents, call external models, or execute shell commands.

## Runtime Versions

- runtime kind: ${summary.runtime_versions.kind ?? "unknown"}
- codex upstream: ${summary.runtime_versions.codex_upstream_commit ?? "unknown"}
- ARL patchset: ${summary.runtime_versions.arl_patchset ?? "unknown"}
- app-server protocol: ${summary.runtime_versions.app_server_protocol_version ?? "unknown"}
- node: ${summary.runtime_versions.node ?? "unknown"}
- platform: ${summary.runtime_versions.platform ?? "unknown"}

## Unknowns And Failures

- verifier status: ${summary.unknowns_failures.verifier_status}
- total claims: ${summary.unknowns_failures.total_claims}
- unknown claims: ${summary.unknowns_failures.unknown_claims}
- not-tested claims: ${summary.unknowns_failures.not_tested_claims}
- contradicted claims: ${summary.unknowns_failures.contradicted_claims}
- missing artifacts: ${summary.unknowns_failures.missing_artifacts.length}
- unsupported claims: ${summary.unknowns_failures.unsupported_claims.length}

## Not Replayed

${summary.non_replayable.map((item) => `- ${item}`).join("\n") || "- none"}
`;
}

async function buildReproducibilitySummary(runRoot) {
  const manifest = await readOptionalJson(path.join(runRoot, "manifest.json"), {});
  const claims = await readOptionalJson(path.join(runRoot, "claims.json"), []);
  const verifierReport = await readOptionalJson(path.join(runRoot, "verifier_report.json"), {});
  const claimCounts = countClaims(Array.isArray(claims) ? claims : []);
  return {
    replay: {
      mode: "read_only_inspection",
      starts_agents: false,
      executes_commands: false,
      calls_external_models: false
    },
    runtime_versions: {
      kind: manifest.runtime?.kind ?? "unknown",
      codex_upstream_commit: manifest.runtime?.codex_upstream_commit ?? "unknown",
      arl_patchset: manifest.runtime?.arl_patchset ?? "unknown",
      app_server_protocol_version: manifest.runtime?.app_server_protocol_version ?? "unknown",
      node: manifest.system?.node ?? process.version,
      platform: manifest.system?.platform ?? process.platform
    },
    unknowns_failures: {
      ...claimCounts,
      verifier_status: verifierReport.status ?? "unknown",
      missing_artifacts: verifierReport.missing_artifacts ?? [],
      unsupported_claims: verifierReport.unsupported_claims ?? [],
      limitations: verifierReport.limitations ?? []
    },
    non_replayable: nonReplayableItems(manifest, verifierReport)
  };
}

export async function createBundleManifest(runRoot) {
  const summary = await buildReproducibilitySummary(runRoot);
  await writeText(path.join(runRoot, "reproduction.md"), reproductionText(summary));

  const files = await walkFiles(runRoot);
  const hashes = {};
  for (const file of files) {
    const relative = path.relative(runRoot, file).replaceAll("\\", "/");
    if (relative === "bundle_manifest.json") continue;
    hashes[relative] = await sha256File(file);
  }
  const manifest = {
    run_root: runRoot,
    created_at: new Date().toISOString(),
    files: Object.keys(hashes).sort(),
    hashes,
    ...summary
  };
  await writeJson(path.join(runRoot, "bundle_manifest.json"), manifest);
  return manifest;
}

export async function validateBundle(runRoot) {
  const manifestPath = path.join(runRoot, "bundle_manifest.json");
  if (!(await pathExists(manifestPath))) {
    return { valid: false, errors: ["bundle_manifest.json missing"] };
  }
  const manifest = await readJson(manifestPath);
  const errors = [];
  if (manifest.replay?.mode !== "read_only_inspection") {
    errors.push("bundle replay mode must be read_only_inspection");
  }
  if (!manifest.runtime_versions) errors.push("runtime_versions missing");
  if (!manifest.unknowns_failures) errors.push("unknowns_failures missing");
  if (!Array.isArray(manifest.non_replayable)) errors.push("non_replayable missing");
  if (!manifest.hashes?.["reproduction.md"]) errors.push("reproduction.md missing from bundle hashes");
  for (const [relative, expected] of Object.entries(manifest.hashes)) {
    const file = path.join(runRoot, relative);
    if (!(await pathExists(file))) {
      errors.push(`${relative} missing`);
      continue;
    }
    const actual = await sha256File(file);
    if (actual !== expected) errors.push(`${relative} hash mismatch`);
  }
  const ledger = await validateLedgerIntegrity(runRoot);
  errors.push(...ledger.errors.map((error) => `ledger: ${error}`));
  return { valid: errors.length === 0, errors };
}

export async function validateLedgerIntegrity(runRoot) {
  const manifestPath = path.join(runRoot, "manifest.json");
  const eventsPath = path.join(runRoot, "events.jsonl");
  const errors = [];
  if (!(await pathExists(manifestPath))) errors.push("manifest.json missing");
  if (!(await pathExists(eventsPath))) errors.push("events.jsonl missing");
  if (errors.length > 0) return { valid: false, errors, event_count: 0 };

  const manifest = await readJson(manifestPath);
  const lines = (await readText(eventsPath)).split(/\r?\n/).filter((line) => line.trim().length > 0);
  const seenEventIds = new Set();
  const seenSequences = new Set();
  let lastSequence = -1;
  for (const [index, line] of lines.entries()) {
    let event;
    try {
      event = JSON.parse(line);
    } catch {
      errors.push(`line ${index + 1} is not valid JSON`);
      continue;
    }
    for (const field of ["event_id", "run_id", "sequence", "timestamp", "type", "producer"]) {
      if (event[field] === undefined || event[field] === null || event[field] === "") {
        errors.push(`line ${index + 1} missing ${field}`);
      }
    }
    if (event.run_id && event.run_id !== manifest.run_id) {
      errors.push(`line ${index + 1} run_id mismatch`);
    }
    if (event.event_id) {
      if (seenEventIds.has(event.event_id)) errors.push(`duplicate event_id ${event.event_id}`);
      seenEventIds.add(event.event_id);
    }
    if (Number.isInteger(event.sequence) && event.sequence >= 0) {
      if (seenSequences.has(event.sequence)) errors.push(`duplicate sequence ${event.sequence}`);
      if (event.sequence < lastSequence) errors.push(`sequence ${event.sequence} appears after ${lastSequence}`);
      seenSequences.add(event.sequence);
      lastSequence = event.sequence;
    }
  }
  return { valid: errors.length === 0, errors, event_count: lines.length };
}
