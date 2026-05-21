import path from "node:path";
import { pathExists, sha256File } from "../fs-utils.mjs";
import { isPathInside } from "../permissions/policy.mjs";

const DEFAULT_CANDIDATE_STRENGTH = "weak";

function eventText(value) {
  return JSON.stringify(value ?? {}).toLowerCase();
}

function getRuntimeMethod(event) {
  return String(event?.method ?? event?.type ?? event?.name ?? "");
}

function artifactUri(event, sequence) {
  return String(
    event?.uri
      ?? event?.artifact_uri
      ?? event?.artifact_path
      ?? event?.file_path
      ?? event?.path
      ?? event?.payload?.uri
      ?? event?.payload?.artifact_uri
      ?? event?.payload?.artifact_path
      ?? event?.payload?.file_path
      ?? event?.payload?.path
      ?? `logs/runtime-events.jsonl#event_${String(sequence).padStart(6, "0")}`
  );
}

function evidenceTypeForRuntimeEvent(event) {
  const method = getRuntimeMethod(event).toLowerCase();
  const text = eventText(event);
  if (method.includes("final") || text.includes("final_message") || text.includes("final message")) {
    return { type: "codex_final_message", kind: "agent_final_message" };
  }
  if (method.includes("mcp") || text.includes("mcp") || text.includes("tool_call") || text.includes("tool result")) {
    return { type: "codex_item", kind: "mcp_tool_call_result" };
  }
  if (method.includes("test") || /\b(npm test|pytest|cargo test|test result)\b/.test(text)) {
    return { type: "test_result", kind: "test_result" };
  }
  if (method.includes("command") || text.includes("command") || text.includes("stdout") || text.includes("stderr")) {
    return { type: "command_output", kind: "command_output" };
  }
  if (method.includes("file") || method.includes("patch") || text.includes("file change") || text.includes("diff")) {
    return { type: "artifact", kind: "file_change" };
  }
  if (method.includes("item/completed") || method.includes("item.completed")) {
    return { type: "codex_item", kind: "codex_item" };
  }
  return null;
}

export function createEvidenceCandidate({ runId, sequence, producer, event }) {
  const classification = evidenceTypeForRuntimeEvent(event);
  if (!classification) return null;
  const sequenceLabel = String(sequence).padStart(6, "0");
  return {
    evidence_id: `candidate_${sequenceLabel}`,
    run_id: runId,
    type: classification.type,
    candidate_kind: classification.kind,
    summary: `${classification.kind.replaceAll("_", " ")} candidate from runtime event`,
    uri: artifactUri(event, sequence),
    hash: event?.hash ?? event?.payload?.hash ?? null,
    created_at: new Date().toISOString(),
    producer,
    strength: event?.strength ?? DEFAULT_CANDIDATE_STRENGTH,
    source_event_type: getRuntimeMethod(event)
  };
}

function candidateArtifactPath(uri) {
  return String(uri ?? "").split("#")[0];
}

export async function promoteEvidenceCandidates({ runRoot, events, evidence }) {
  const existing = new Set(evidence.map((item) => item.evidence_id));
  const promoted = [];
  for (const event of events) {
    const candidate = event.evidence_candidate;
    if (!candidate) continue;
    const uri = candidateArtifactPath(candidate.uri);
    if (!uri || !isPathInside(runRoot, uri)) continue;
    const artifactPath = path.join(runRoot, uri);
    if (!(await pathExists(artifactPath))) continue;
    const evidenceId = `evidence_${candidate.evidence_id}`;
    if (existing.has(evidenceId)) continue;
    const item = {
      evidence_id: evidenceId,
      run_id: candidate.run_id,
      type: candidate.type,
      summary: candidate.summary,
      uri,
      hash: await sha256File(artifactPath),
      created_at: new Date().toISOString(),
      producer: candidate.producer,
      strength: candidate.strength
    };
    evidence.push(item);
    existing.add(evidenceId);
    promoted.push(item);
  }
  return promoted;
}

export async function computeEvidenceHealth({ claims, evidence, runRoot }) {
  const evidenceById = new Map(evidence.map((item) => [item.evidence_id, item]));
  const issues = [];
  let linkedClaims = 0;
  let supportedClaims = 0;
  let unknownClaims = 0;

  for (const item of evidence) {
    const artifactPath = path.join(runRoot, item.uri);
    if (!(await pathExists(artifactPath))) {
      issues.push({ kind: "missing_artifact", evidence_id: item.evidence_id, uri: item.uri });
      continue;
    }
    const actualHash = await sha256File(artifactPath);
    if (item.hash && item.hash !== actualHash) {
      issues.push({ kind: "hash_mismatch", evidence_id: item.evidence_id, expected: item.hash, actual: actualHash });
    }
  }

  for (const claim of claims) {
    if (claim.status === "unknown" || claim.status === "not_tested") unknownClaims += 1;
    const linkedEvidence = claim.evidence_ids.map((id) => evidenceById.get(id)).filter(Boolean);
    if (linkedEvidence.length > 0) linkedClaims += 1;
    if (claim.status === "supported") supportedClaims += 1;
    if (claim.status === "supported" && linkedEvidence.length === 0) {
      issues.push({ kind: "unsupported_supported_claim", claim_id: claim.claim_id });
    }
    for (const evidenceId of claim.evidence_ids) {
      if (!evidenceById.has(evidenceId)) {
        issues.push({ kind: "missing_evidence", claim_id: claim.claim_id, evidence_id: evidenceId });
      }
    }
  }

  const contradicted = claims.filter((claim) => claim.status === "contradicted").length;
  const weakEvidence = evidence.filter((item) => item.strength === "weak" || item.strength === "unknown").length;
  const label = issues.some((issue) => ["missing_artifact", "hash_mismatch", "unsupported_supported_claim"].includes(issue.kind))
    ? "invalid"
    : contradicted > 0
      ? "needs_review"
      : weakEvidence > 0
        ? "weak"
        : "healthy";

  return {
    label,
    counts: {
      claims: claims.length,
      evidence: evidence.length,
      linked_claims: linkedClaims,
      supported_claims: supportedClaims,
      unknown_claims: unknownClaims,
      issues: issues.length
    },
    issues
  };
}
