import { sha256Text } from "./fs-utils.mjs";

export function compilePrompt({ objective, role = "Principal Investigator", domainPack = null }) {
  const template = [
    `Role: ${role}`,
    `Objective: ${objective.title}`,
    `Goal: ${objective.goal}`,
    `Domain: ${objective.domain}`,
    `Risk: ${objective.risk_level}`,
    "Rules:",
    "- Produce typed artifacts.",
    "- Preserve unknowns.",
    "- Do not make unsupported claims.",
    "- Do not use forbidden actions.",
    domainPack ? `Domain capabilities: ${domainPack.capabilities.join(", ")}` : "Domain capabilities: default"
  ].join("\n");
  return {
    compiled_prompt: template,
    prompt_hash: sha256Text(template),
    prompt_metadata: {
      role,
      objective_id: objective.id,
      immutable: true
    }
  };
}

