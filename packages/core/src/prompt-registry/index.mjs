import path from "node:path";
import { ensureDir, readJson, sha256Text, writeJson } from "../fs-utils.mjs";

export async function registerPromptTemplate({ registryRoot, promptId, version, role, template }) {
  const hash = sha256Text(template);
  const record = { prompt_id: promptId, version, role, template, hash, immutable: true };
  await ensureDir(registryRoot);
  await writeJson(path.join(registryRoot, `${promptId}.${version}.json`), record);
  return record;
}

export async function loadPromptTemplate(registryRoot, promptId, version) {
  return readJson(path.join(registryRoot, `${promptId}.${version}.json`));
}

export function evaluatePromptRun({ claims, evidence }) {
  const unsupported = claims.filter((claim) => claim.status === "supported" && claim.evidence_ids.length === 0).length;
  return {
    task_success: claims.some((claim) => claim.status === "supported"),
    evidence_completeness: evidence.length === 0 ? 0 : claims.filter((claim) => claim.evidence_ids.length > 0).length / claims.length,
    unsupported_claim_rate: claims.length === 0 ? 0 : unsupported / claims.length,
    verification_pass_rate: unsupported === 0 ? 1 : 0
  };
}

