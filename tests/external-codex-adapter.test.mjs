import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import { ExternalCodexExecAdapter, loadObjective, readJson } from "../packages/core/src/index.mjs";
import { runFreeformAgentPrompt } from "../services/orchestrator/src/freeform-agent-runner.mjs";

const repoRoot = process.cwd();

test("ExternalCodexExecAdapter runs fake codex, captures JSONL, and maps events", async () => {
  const tmp = await mkdtemp(path.join(os.tmpdir(), "fake-codex-"));
  const fakeCodex = path.join(tmp, "fake-codex.mjs");
  await writeFile(fakeCodex, `
import { writeFileSync } from "node:fs";
const args = process.argv.slice(2);
if (args.includes("--version")) {
  console.log("fake-codex 1.0.0");
  process.exit(0);
}
const addDirIndex = args.indexOf("--add-dir");
if (addDirIndex !== -1) {
  writeFileSync(args[addDirIndex + 1] + "/fake-artifact.txt", "agent artifact\\n", "utf8");
}
const finalIndex = args.indexOf("--output-last-message");
if (finalIndex !== -1) {
  writeFileSync(args[finalIndex + 1], "fake final message\\n", "utf8");
}
console.log(JSON.stringify({ type: "thread.started", thread_id: "thread_fake" }));
console.log(JSON.stringify({ type: "turn.completed" }));
`, "utf8");

  const loaded = await loadObjective(path.join(repoRoot, "examples", "objectives", "code-bugfix.yaml"));
  const adapter = new ExternalCodexExecAdapter({ codexCommand: process.execPath, baseArgs: [fakeCodex] });
  assert.equal(adapter.locate().found, true);
  const result = await adapter.run({
    objective: loaded.data,
    objectiveRaw: loaded.raw,
    repoRoot,
    runId: "test-external-codex"
  });
  try {
    assert.equal(result.exitCode, 0);
    assert.equal(result.mappedEvents.length, 2);
    const manifest = await readJson(path.join(result.runRoot, "manifest.json"));
    assert.equal(manifest.runtime.kind, "external_codex_cli");
    assert.equal(manifest.summary.codex_execution, true);
    const evidence = await readJson(path.join(result.runRoot, "evidence.json"));
    assert.ok(evidence.some((item) => item.evidence_id === "evidence_external_stdout"));
    assert.ok(evidence.some((item) => item.uri === "artifacts/fake-artifact.txt"));
  } finally {
    await rm(result.runRoot, { recursive: true, force: true });
    await rm(tmp, { recursive: true, force: true });
  }
});

test("freeform agent prompt creates a generic objective and runs in artifact-enabled sandbox", async () => {
  const tmp = await mkdtemp(path.join(os.tmpdir(), "fake-freeform-codex-"));
  const fakeCodex = path.join(tmp, "fake-codex.mjs");
await writeFile(fakeCodex, `
import { readFileSync, writeFileSync } from "node:fs";
const args = process.argv.slice(2);
if (args.includes("--version")) {
  console.log("fake-codex 1.0.0");
  process.exit(0);
}
const prompt = readFileSync(0, "utf8");
if (!prompt.includes("Artifact output directory") || !prompt.includes("workspace")) process.exit(2);
const workspaceIndex = args.indexOf("--cd");
writeFileSync(args[workspaceIndex + 1] + "/experiment.py", "print('ok')\\n", "utf8");
writeFileSync(process.env.ARL_ARTIFACTS_DIR + "/chart.svg", "<svg xmlns='http://www.w3.org/2000/svg'></svg>\\n", "utf8");
const finalIndex = args.indexOf("--output-last-message");
writeFileSync(args[finalIndex + 1], "produced chart.svg\\n", "utf8");
console.log(JSON.stringify({ type: "thread.started", thread_id: "thread_fake" }));
console.log(JSON.stringify({ type: "turn.completed" }));
`, "utf8");
  const adapter = new ExternalCodexExecAdapter({ codexCommand: process.execPath, baseArgs: [fakeCodex] });
  const result = await runFreeformAgentPrompt("Create an ML chart from current data.", repoRoot, {
    adapter,
    runId: "test-freeform-agent"
  });
  try {
    assert.equal(result.exitCode, 0);
    assert.match(result.objectivePath, /\.arl\/objectives\//);
    const manifest = await readJson(path.join(result.runRoot, "manifest.json"));
    assert.equal(manifest.runtime.kind, "external_codex_cli");
    assert.match(manifest.summary.agent_artifacts_dir, /workspace\/artifacts$/);
    const evidence = await readJson(path.join(result.runRoot, "evidence.json"));
    assert.ok(evidence.some((item) => item.uri === "workspace/artifacts/chart.svg"));
    assert.ok(evidence.some((item) => item.uri === "workspace/experiment.py"));
  } finally {
    await rm(result.runRoot, { recursive: true, force: true });
    await rm(path.join(repoRoot, result.objectivePath), { force: true });
    await rm(tmp, { recursive: true, force: true });
  }
});

test("ExternalCodexExecAdapter streams JSONL, stderr, artifacts, and completion events while running", async () => {
  const tmp = await mkdtemp(path.join(os.tmpdir(), "fake-streaming-codex-"));
  const fakeCodex = path.join(tmp, "fake-codex.mjs");
  await writeFile(fakeCodex, `
import { readFileSync, writeFileSync } from "node:fs";
if (process.argv.includes("--version")) {
  console.log("fake-codex 1.0.0");
  process.exit(0);
}
readFileSync(0, "utf8");
await new Promise((resolve) => setTimeout(resolve, 40));
console.log(JSON.stringify({ type: "thread.started", thread_id: "thread_stream" }));
await new Promise((resolve) => setTimeout(resolve, 80));
console.error("stream warning");
writeFileSync(process.env.ARL_ARTIFACTS_DIR + "/stream-chart.svg", "<svg xmlns='http://www.w3.org/2000/svg'></svg>\\n", "utf8");
console.log(JSON.stringify({ type: "item.completed", item: { type: "command_execution", command: "python experiment.py", exit_code: 0 } }));
await new Promise((resolve) => setTimeout(resolve, 80));
console.log(JSON.stringify({ type: "turn.completed" }));
`, "utf8");

  const loaded = await loadObjective(path.join(repoRoot, "examples", "objectives", "code-bugfix.yaml"));
  const adapter = new ExternalCodexExecAdapter({ codexCommand: process.execPath, baseArgs: [fakeCodex] });
  const events = [];
  const started = await adapter.start({
    objective: loaded.data,
    objectiveRaw: loaded.raw,
    repoRoot,
    runId: "test-external-codex-stream",
    onEvent: (event) => events.push(event)
  });
  try {
    await new Promise((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error("stream event timeout")), 1000);
      const interval = setInterval(() => {
        if (events.some((event) => event.type === "runtime.thread_started")) {
          clearTimeout(timeout);
          clearInterval(interval);
          resolve();
        }
      }, 10);
    });
    assert.equal(started.child.exitCode, null, "event should arrive before process exits");
    const result = await started.promise;
    assert.equal(result.exitCode, 0);
    assert.ok(events.some((event) => event.type === "runtime.stderr"));
    assert.ok(events.some((event) => event.type === "command.completed"));
    assert.ok(events.some((event) => event.type === "artifact.created" && event.payload.uri === "workspace/artifacts/stream-chart.svg"));
    assert.ok(events.some((event) => event.type === "run.completed"));
    const evidence = await readJson(path.join(result.runRoot, "evidence.json"));
    assert.ok(evidence.some((item) => item.uri === "workspace/artifacts/stream-chart.svg"));
  } finally {
    await rm(started.runRoot, { recursive: true, force: true });
    await rm(tmp, { recursive: true, force: true });
  }
});
