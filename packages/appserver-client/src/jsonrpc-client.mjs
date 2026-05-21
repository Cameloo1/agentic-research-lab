import { spawn } from "node:child_process";
import { EventEmitter } from "node:events";
import readline from "node:readline";

export class JsonRpcClient {
  constructor(command, args = [], options = {}) {
    this.command = command;
    this.args = args;
    this.options = options;
    this.nextId = 1;
    this.pending = new Map();
    this.process = null;
    this.events = new EventEmitter();
  }

  start() {
    this.process = spawn(this.command, this.args, {
      cwd: this.options.cwd,
      env: this.options.env,
      stdio: ["pipe", "pipe", "pipe"]
    });
    const rl = readline.createInterface({ input: this.process.stdout });
    rl.on("line", (line) => {
      if (!line.trim()) return;
      const message = JSON.parse(line);
      const pending = message.id === undefined ? null : this.pending.get(message.id);
      if (pending) {
        this.pending.delete(message.id);
        if (message.error) pending.reject(new Error(message.error.message));
        else pending.resolve(message.result);
      } else if (message.method) {
        this.events.emit("notification", message);
        this.events.emit(message.method, message);
      }
    });
    return this;
  }

  request(method, params = {}) {
    if (!this.process) throw new Error("JsonRpcClient not started");
    const id = this.nextId++;
    const payload = { jsonrpc: "2.0", id, method, params };
    const promise = new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
    });
    this.process.stdin.write(`${JSON.stringify(payload)}\n`);
    return promise;
  }

  onNotification(listener) {
    this.events.on("notification", listener);
    return () => this.events.off("notification", listener);
  }

  waitForNotification(method, timeoutMs = 2000) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.events.off(method, handler);
        reject(new Error(`timed out waiting for notification: ${method}`));
      }, timeoutMs);
      const handler = (message) => {
        clearTimeout(timer);
        resolve(message);
      };
      this.events.once(method, handler);
    });
  }

  stop() {
    if (this.process) {
      const child = this.process;
      this.process = null;
      return new Promise((resolve) => {
        const timer = setTimeout(resolve, 1000);
        child.once("close", () => {
          clearTimeout(timer);
          resolve();
        });
        child.stdin.end();
        child.kill();
      });
    }
    return Promise.resolve();
  }
}
