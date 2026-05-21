import path from "node:path";
import { readJson } from "../fs-utils.mjs";

const schemaCache = new Map();

async function loadSchema(schemaPath) {
  const absolute = path.resolve(schemaPath);
  if (!schemaCache.has(absolute)) {
    schemaCache.set(absolute, await readJson(absolute));
  }
  return schemaCache.get(absolute);
}

function typeMatches(value, type) {
  if (type === "array") return Array.isArray(value);
  if (type === "object") return value !== null && typeof value === "object" && !Array.isArray(value);
  if (type === "number") return typeof value === "number" && Number.isFinite(value);
  return typeof value === type;
}

async function resolveRef(ref, schemaDir) {
  const refPath = ref.split("#")[0];
  return loadSchema(path.resolve(schemaDir, refPath));
}

async function validateNode(value, schema, schemaDir, pointer, errors) {
  if (schema.$ref) {
    return validateNode(value, await resolveRef(schema.$ref, schemaDir), schemaDir, pointer, errors);
  }

  if (schema.type && !typeMatches(value, schema.type)) {
    errors.push(`${pointer} expected ${schema.type}`);
    return;
  }

  if (schema.enum && !schema.enum.includes(value)) {
    errors.push(`${pointer} expected one of ${schema.enum.join(", ")}`);
  }

  if (schema.pattern && typeof value === "string" && !(new RegExp(schema.pattern).test(value))) {
    errors.push(`${pointer} does not match ${schema.pattern}`);
  }

  if (schema.minLength && typeof value === "string" && value.length < schema.minLength) {
    errors.push(`${pointer} must be at least ${schema.minLength} characters`);
  }

  if (schema.minimum !== undefined && typeof value === "number" && value < schema.minimum) {
    errors.push(`${pointer} must be >= ${schema.minimum}`);
  }

  if (schema.minItems !== undefined && Array.isArray(value) && value.length < schema.minItems) {
    errors.push(`${pointer} must have at least ${schema.minItems} item(s)`);
  }

  if (schema.type === "object" && schema.required) {
    for (const key of schema.required) {
      if (!(key in value)) errors.push(`${pointer}.${key} is required`);
    }
  }

  if (schema.type === "object" && schema.properties && value && typeof value === "object") {
    for (const [key, childSchema] of Object.entries(schema.properties)) {
      if (key in value) {
        await validateNode(value[key], childSchema, schemaDir, `${pointer}.${key}`, errors);
      }
    }
  }

  if (schema.type === "array" && schema.items && Array.isArray(value)) {
    for (const [index, item] of value.entries()) {
      await validateNode(item, schema.items, schemaDir, `${pointer}[${index}]`, errors);
    }
  }
}

export async function validateWithSchema(value, schemaPath) {
  const schema = await loadSchema(schemaPath);
  const errors = [];
  await validateNode(value, schema, path.dirname(path.resolve(schemaPath)), "$", errors);
  return { valid: errors.length === 0, errors };
}

