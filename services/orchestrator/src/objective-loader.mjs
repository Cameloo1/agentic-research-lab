import { loadObjective, validateObjective } from "../../../packages/core/src/index.mjs";

export async function loadValidatedObjective(objectivePath, repoRoot = process.cwd()) {
  const loaded = await loadObjective(objectivePath);
  const validation = await validateObjective(loaded.data, repoRoot);
  if (!validation.valid) {
    throw new Error(validation.errors.join("\n"));
  }
  return loaded;
}

