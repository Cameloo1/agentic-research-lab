import path from "node:path";
import { ensureDir, readJson, writeJson } from "../fs-utils.mjs";

export async function proposeTool({ registryRoot, tool }) {
  const record = { ...tool, status: "quarantined", proposed_at: new Date().toISOString() };
  await ensureDir(registryRoot);
  await writeJson(path.join(registryRoot, `${tool.tool_id}.json`), record);
  return record;
}

export function canPromoteTool(tool) {
  const missing = [];
  if (!tool.input_schema) missing.push("input_schema");
  if (!tool.output_schema) missing.push("output_schema");
  if (!tool.permission_manifest) missing.push("permission_manifest");
  if (!tool.tests || tool.tests.length === 0) missing.push("tests");
  if (!tool.docs) missing.push("docs");
  if (tool.verifier_approved !== true) missing.push("verifier_approved");
  return { allowed: missing.length === 0, missing };
}

export async function promoteTool({ registryRoot, toolId }) {
  const file = path.join(registryRoot, `${toolId}.json`);
  const tool = await readJson(file);
  const promotion = canPromoteTool(tool);
  if (!promotion.allowed) {
    return { promoted: false, missing: promotion.missing, tool };
  }
  const promoted = { ...tool, status: "promoted", promoted_at: new Date().toISOString() };
  await writeJson(file, promoted);
  return { promoted: true, missing: [], tool: promoted };
}

