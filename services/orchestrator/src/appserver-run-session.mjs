import path from "node:path";
import { ArlCodexdClient, mapAppServerEvent } from "../../../packages/appserver-client/src/index.mjs";
import { appendJsonl, ensureDir } from "../../../packages/core/src/fs-utils.mjs";

export class AppServerRunSession {
  constructor({ repoRoot = process.cwd(), runRoot, runId }) {
    this.repoRoot = repoRoot;
    this.runRoot = runRoot;
    this.runId = runId;
    this.client = new ArlCodexdClient({ repoRoot, runRoot });
    this.sequence = 1;
    this.notifications = [];
    this.pendingWrites = new Set();
    this.unsubscribe = null;
    this.rawLog = path.join(runRoot, "logs", "appserver-raw.jsonl");
    this.mappedLog = path.join(runRoot, "logs", "appserver-events.jsonl");
  }

  async start() {
    await ensureDir(path.dirname(this.rawLog));
    this.client.start();
    this.unsubscribe = this.client.onNotification((message) => {
      this.notifications.push(message);
      const write = (async () => {
        await appendJsonl(this.rawLog, message);
        await appendJsonl(this.mappedLog, mapAppServerEvent(message, this.runId, this.sequence++));
      })();
      this.pendingWrites.add(write);
      write.finally(() => this.pendingWrites.delete(write));
    });
    await this.client.initialize();
    await this.client.attachRun();
    return this;
  }

  createThreadForRole(role, objectiveId) {
    return this.client.createThreadForRole(role, objectiveId);
  }

  startTurn({ threadId, input, role }) {
    return this.client.startTurn({ threadId, input, role });
  }

  respondApproval(params) {
    return this.client.respondApproval(params);
  }

  cancel(reason) {
    return this.client.cancelRun(reason);
  }

  waitForNotification(method, timeoutMs) {
    return this.client.waitForNotification(method, timeoutMs);
  }

  async drain() {
    await Promise.all([...this.pendingWrites]);
  }

  async stop() {
    this.unsubscribe?.();
    await this.client.stop();
  }
}

export async function createAppServerRunSession(options) {
  const session = new AppServerRunSession(options);
  return session.start();
}
