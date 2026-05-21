import path from "node:path";
import { existsSync } from "node:fs";
import { runtimeBinaryCandidates } from "../../core/src/index.mjs";
import { JsonRpcClient } from "./jsonrpc-client.mjs";

export class ArlCodexdClient {
  constructor({ repoRoot = process.cwd(), runRoot }) {
    this.binary = runtimeBinaryCandidates(repoRoot, "arl-codexd").find((candidate) => existsSync(candidate))
      ?? path.join(repoRoot, "runtime", "arl-codex", "shim", "target", "debug", `arl-codexd${process.platform === "win32" ? ".exe" : ""}`);
    this.runRoot = runRoot;
    this.client = null;
  }

  start() {
    this.client = new JsonRpcClient(this.binary, ["--listen", "stdio://", "--arl-run-root", this.runRoot]).start();
    return this;
  }

  runtimeInfo() {
    return this.client.request("arl.runtime.info", {});
  }

  initialize(clientInfo = { name: "autoresearch-lab", version: "0.1.0" }) {
    return this.client.request("initialize", {
      client_info: clientInfo
    });
  }

  attachRun() {
    return this.client.request("arl.run.attach", { run_root: this.runRoot });
  }

  runStatus() {
    return this.client.request("arl.run.status", { run_root: this.runRoot });
  }

  getPolicy() {
    return this.client.request("arl.policy.get", {});
  }

  setPolicy(policy) {
    return this.client.request("arl.policy.set", policy);
  }

  listEvidence() {
    return this.client.request("arl.evidence.list", { run_root: this.runRoot });
  }

  createThread(params = {}) {
    return this.client.request("thread/start", params);
  }

  createThreadForRole(role, objectiveId) {
    return this.client.request("arl.thread.create_for_role", {
      role,
      objective_id: objectiveId
    });
  }

  startTurn({ threadId, input, role }) {
    return this.client.request("turn/start", {
      thread_id: threadId,
      input,
      role
    });
  }

  respondApproval({ approvalId, decision, reason }) {
    return this.client.request("arl.approval.respond", {
      approval_id: approvalId,
      decision,
      reason
    });
  }

  cancelRun(reason = "cancelled by client") {
    return this.client.request("arl.run.cancel", {
      run_root: this.runRoot,
      reason
    });
  }

  onNotification(listener) {
    return this.client.onNotification(listener);
  }

  waitForNotification(method, timeoutMs) {
    return this.client.waitForNotification(method, timeoutMs);
  }

  stop() {
    return this.client?.stop() ?? Promise.resolve();
  }
}
