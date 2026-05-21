import { validateApprovalDecision } from "../../../packages/core/src/index.mjs";

export function createApprovalRequest({ runId, agentId, action, command, riskLevel, reason }) {
  return {
    approval_id: `approval_${Date.now()}`,
    run_id: runId,
    requesting_agent: agentId,
    requested_action: action,
    command_or_tool: command,
    risk_level: riskLevel,
    policy_reason: reason,
    status: "pending",
    allowed_responses: ["approve_once", "approve_for_run", "deny"]
  };
}

export function decideApproval(request, decision) {
  const validation = validateApprovalDecision(decision, request.allowed_responses);
  if (!validation.allowed) {
    throw new Error(`invalid approval decision: ${decision}`);
  }
  return { ...request, status: decision, decided_at: new Date().toISOString() };
}
