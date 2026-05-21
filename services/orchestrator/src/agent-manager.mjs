export const DEFAULT_AGENT_ROLES = [
  "Principal Investigator",
  "Planner",
  "Builder",
  "Verifier",
  "Reviewer",
  "Evidence Librarian",
  "Toolsmith",
  "Domain Specialist"
];

export function createAgentPlan(objective, roles = DEFAULT_AGENT_ROLES) {
  return roles.map((role, index) => ({
    agent_id: `agent_${String(index + 1).padStart(3, "0")}`,
    role,
    objective_id: objective.id,
    thread_id: `${objective.id}:${role.toLowerCase().replaceAll(" ", "-")}`,
    output_mode: "typed_artifacts"
  }));
}

export function enforceAgentBudget(objective, roles = DEFAULT_AGENT_ROLES) {
  const maxTurns = objective.budgets?.max_agent_turns;
  if (Number.isInteger(maxTurns) && maxTurns < roles.length) {
    throw new Error(`agent role plan requires ${roles.length} turns but budget allows ${maxTurns}`);
  }
  return true;
}

export function validateAcyclicHandoffs(handoffs) {
  const edges = new Map();
  for (const handoff of handoffs) {
    if (!edges.has(handoff.from)) edges.set(handoff.from, []);
    edges.get(handoff.from).push(handoff.to);
  }

  const visiting = new Set();
  const visited = new Set();
  function visit(node) {
    if (visiting.has(node)) return false;
    if (visited.has(node)) return true;
    visiting.add(node);
    for (const next of edges.get(node) ?? []) {
      if (!visit(next)) return false;
    }
    visiting.delete(node);
    visited.add(node);
    return true;
  }

  for (const node of edges.keys()) {
    if (!visit(node)) return { valid: false, error: `cycle detected at ${node}` };
  }
  return { valid: true, error: null };
}
