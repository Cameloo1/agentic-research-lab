import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { readdir } from "node:fs/promises";
import { loadObjective, parseYaml, validateObjective, validateWithSchema } from "../packages/core/src/index.mjs";
import { readJson } from "../packages/core/src/fs-utils.mjs";

const repoRoot = process.cwd();

test("constrained yaml parser reads nested objective contracts", async () => {
  const { data } = await loadObjective(path.join(repoRoot, "examples", "objectives", "code-bugfix.yaml"));
  assert.equal(data.id, "code-bugfix");
  assert.equal(data.runtime.mode, "dry_run");
  assert.equal(data.permissions.commands.allow[0], "node");
  assert.equal(data.required_outputs.includes("report.md"), true);
});

test("example objectives validate against schema and policy", async () => {
  const objectiveRoot = path.join(repoRoot, "examples", "objectives");
  const files = (await readdir(objectiveRoot)).filter((file) => file.endsWith(".yaml")).sort();
  const domains = new Set();
  for (const file of files) {
    const { data } = await loadObjective(path.join(objectiveRoot, file));
    const result = await validateObjective(data, repoRoot);
    assert.deepEqual(result.errors, []);
    assert.equal(result.valid, true);
    domains.add(data.domain);
  }
  assert.deepEqual([...domains].sort(), ["business", "code", "ml", "quant", "rl", "security", "simulation"]);
});

test("schemas reject missing required fields", async () => {
  const result = await validateWithSchema({ id: "missing" }, path.join(repoRoot, "schemas", "objective.schema.json"));
  assert.equal(result.valid, false);
  assert.ok(result.errors.some((error) => error.includes("$.title is required")));
});

test("all domain pack fixtures validate", async () => {
  const packs = ["code", "ml", "quant", "security", "business", "rl", "simulation"];
  for (const pack of packs) {
    const value = await readJson(path.join(repoRoot, "python", "domain_packs", pack, "pack.json"));
    const result = await validateWithSchema(value, path.join(repoRoot, "schemas", "domain-pack.schema.json"));
    assert.equal(result.valid, true, `${pack}: ${result.errors.join(", ")}`);
  }
});

test("parser supports inline maps and arrays used by fixtures", () => {
  const parsed = parseYaml("root:\n  items:\n    - id: one\n      value: 1\n    - id: two\n      value: 2\n");
  assert.equal(parsed.root.items[1].id, "two");
  assert.equal(parsed.root.items[1].value, 2);
});
