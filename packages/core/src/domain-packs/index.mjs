import path from "node:path";
import { readJson } from "../fs-utils.mjs";
import { validateWithSchema } from "../schemas/validation.mjs";

export async function loadDomainPack(repoRoot, domain) {
  return readJson(path.join(repoRoot, "python", "domain_packs", domain, "pack.json"));
}

export async function validateDomainPack(repoRoot, domain) {
  const pack = await loadDomainPack(repoRoot, domain);
  const result = await validateWithSchema(pack, path.join(repoRoot, "schemas", "domain-pack.schema.json"));
  return { pack, ...result };
}

