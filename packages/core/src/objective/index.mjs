import path from "node:path";
import { readText } from "../fs-utils.mjs";
import { parseYaml } from "../simple-yaml.mjs";
import { validateWithSchema } from "../schemas/validation.mjs";
import { validateObjectivePolicy } from "../permissions/policy.mjs";

export async function loadObjective(objectivePath) {
  const text = await readText(objectivePath);
  const ext = path.extname(objectivePath).toLowerCase();
  const data = ext === ".json" ? JSON.parse(text) : parseYaml(text);
  return { data, raw: text, path: objectivePath };
}

export async function validateObjective(objective, repoRoot = process.cwd()) {
  const schemaPath = path.join(repoRoot, "schemas", "objective.schema.json");
  const schemaResult = await validateWithSchema(objective, schemaPath);
  const policyResult = validateObjectivePolicy(objective);
  return {
    valid: schemaResult.valid && policyResult.valid,
    errors: [...schemaResult.errors, ...policyResult.errors]
  };
}

