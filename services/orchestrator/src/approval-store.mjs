import path from "node:path";
import { appendJsonl, ensureDir, pathExists, readJson, writeJson } from "../../../packages/core/src/fs-utils.mjs";
import { createApprovalRequest, decideApproval } from "./approval-manager.mjs";

function storePaths(repoRoot) {
  const root = path.join(repoRoot, ".arl", "approvals");
  return {
    root,
    queue: path.join(root, "queue.json"),
    events: path.join(root, "approval-events.jsonl")
  };
}

export async function listApprovalRequests(repoRoot, { includeDecided = true } = {}) {
  const paths = storePaths(repoRoot);
  if (!(await pathExists(paths.queue))) return [];
  const approvals = await readJson(paths.queue);
  return includeDecided ? approvals : approvals.filter((item) => item.status === "pending");
}

async function saveApprovals(repoRoot, approvals) {
  const paths = storePaths(repoRoot);
  await ensureDir(paths.root);
  await writeJson(paths.queue, approvals);
}

export async function queueApprovalRequest(repoRoot, request) {
  const approvals = await listApprovalRequests(repoRoot);
  const approval = request.approval_id
    ? { ...request, status: request.status ?? "pending" }
    : createApprovalRequest(request);
  approvals.push(approval);
  await saveApprovals(repoRoot, approvals);
  await appendJsonl(storePaths(repoRoot).events, {
    timestamp: new Date().toISOString(),
    type: "approval.requested",
    approval
  });
  return approval;
}

export async function respondApprovalRequest(repoRoot, approvalId, decision, reason = "") {
  const approvals = await listApprovalRequests(repoRoot);
  const index = approvals.findIndex((item) => item.approval_id === approvalId);
  if (index === -1) {
    throw new Error(`approval not found: ${approvalId}`);
  }
  const decided = decideApproval(approvals[index], decision);
  decided.decision_reason = reason;
  approvals[index] = decided;
  await saveApprovals(repoRoot, approvals);
  await appendJsonl(storePaths(repoRoot).events, {
    timestamp: decided.decided_at,
    type: "approval.decided",
    approval_id: approvalId,
    decision,
    reason
  });
  return decided;
}
