import { spawn, spawnSync } from "node:child_process";
import { createWriteStream } from "node:fs";
import path from "node:path";
import { RuntimeAdapter, RUNTIME_KINDS } from "./interface.mjs";
import { appendJsonl, ensureDir, pathExists, readJson, sha256File, walkFiles, writeJson, writeText } from "../fs-utils.mjs";
import { createDryRunFolder } from "../run-ledger/index.mjs";
import { refreshRunArtifacts } from "../run-ledger/finalize.mjs";
import { mapCodexEvent, parseCodexJsonl } from "../codex-event-mapper.mjs";

export class ExternalCodexExecAdapter extends RuntimeAdapter {
  constructor({ codexCommand = "codex.cmd", baseArgs = [] } = {}) {
    super(RUNTIME_KINDS.externalCodexCli);
    this.codexCommand = codexCommand;
    this.baseArgs = baseArgs;
  }

  locate() {
    const result = spawnSync(this.codexCommand, [...this.baseArgs, "--version"], {
      encoding: "utf8",
      shell: process.platform === "win32" && this.codexCommand.endsWith(".cmd")
    });
    return {
      found: result.status === 0,
      version: result.stdout?.trim() ?? "",
      stderr: result.stderr?.trim() ?? ""
    };
  }

  buildCommand({ workspace, artifactsDir, finalMessagePath, prompt }) {
    return {
      command: this.codexCommand,
      input: prompt,
      args: [
        ...this.baseArgs,
        "exec",
        "--json",
        "--config",
        "approval_policy=\"never\"",
        "--sandbox",
        "workspace-write",
        "--skip-git-repo-check",
        "--cd",
        workspace,
        "--add-dir",
        artifactsDir,
        "--output-last-message",
        finalMessagePath,
        "-"
      ]
    };
  }

  async prepareRun({ objective, objectiveRaw, repoRoot, runId, prompt = null, promptFactory = null }) {
    const foundation = await createDryRunFolder({ objective, objectiveRaw, repoRoot, runId });
    const runRoot = foundation.runRoot;
    const workspace = path.join(runRoot, "workspace");
    const runArtifactsDir = path.join(runRoot, "artifacts");
    const workspaceArtifactsDir = path.join(workspace, "artifacts");
    await ensureDir(workspaceArtifactsDir);
    const finalMessagePath = path.join(runRoot, "artifacts", "final-message.md");
    const compiledPrompt = promptFactory
      ? promptFactory({ runRoot, workspace, artifactsDir: workspaceArtifactsDir, runArtifactsDir, finalMessagePath })
      : prompt ?? [
      `Autoresearch objective: ${objective.title}`,
      objective.goal,
      `Write any durable deliverables to this artifact directory: ${workspaceArtifactsDir}`,
      "Create and run code inside the workspace as needed.",
      "Return a concise evidence-linked final message. Do not modify files outside the workspace or artifact directory."
    ].join("\n\n");
    const commandSpec = this.buildCommand({
      workspace,
      artifactsDir: runArtifactsDir,
      finalMessagePath,
      prompt: compiledPrompt
    });
    return {
      ...foundation,
      workspace,
      runArtifactsDir,
      workspaceArtifactsDir,
      finalMessagePath,
      compiledPrompt,
      commandSpec
    };
  }

  event(runId, sequence, type, producer, payload = {}) {
    return {
      event_id: `event_${String(sequence).padStart(6, "0")}`,
      run_id: runId,
      sequence,
      timestamp: new Date().toISOString(),
      type,
      producer,
      payload
    };
  }

  async appendEvent({ runRoot, event, onEvent = null }) {
    await appendJsonl(path.join(runRoot, "events.jsonl"), event);
    try {
      onEvent?.(event);
    } catch {
      // Event listeners are observational and must not break run execution.
    }
  }

  async collectAgentArtifacts({ runRoot, runId }) {
    const evidence = await readJson(path.join(runRoot, "evidence.json"));
    const existing = new Set(evidence.map((item) => item.evidence_id));
    const addEvidence = async ({ evidenceId, uri, summary, type = "artifact", strength = "medium" }) => {
      if (existing.has(evidenceId)) return;
      const artifactPath = path.join(runRoot, uri);
      if (!(await pathExists(artifactPath))) return;
      evidence.push({
        evidence_id: evidenceId,
        run_id: runId,
        type,
        summary,
        uri,
        hash: await sha256File(artifactPath),
        created_at: new Date().toISOString(),
        producer: "external-codex-adapter",
        strength
      });
      existing.add(evidenceId);
    };

    const finalMessagePath = path.join(runRoot, "artifacts", "final-message.md");
    const finalMessageHash = await sha256File(finalMessagePath);
    for (const item of evidence) {
      if (item.uri === "artifacts/final-message.md") {
        item.hash = finalMessageHash;
        item.summary = "External Codex final message artifact exists and is hashed.";
        item.producer = "external-codex-adapter";
      }
    }

    for (const rootName of ["artifacts", "workspace"]) {
      const root = path.join(runRoot, rootName);
      if (!(await pathExists(root))) continue;
      for (const file of await walkFiles(root)) {
        const uri = path.relative(runRoot, file).replaceAll("\\", "/");
        if ([
          "artifacts/hypotheses.json",
          "artifacts/experiment_plan.json",
          "artifacts/final-message.md"
        ].includes(uri)) continue;
        const evidenceId = `evidence_agent_${uri.replace(/[^a-zA-Z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 80)}`;
        await addEvidence({
          evidenceId,
          uri,
          summary: `Agent-produced file captured from ${rootName}: ${uri}`,
          strength: rootName === "artifacts" ? "strong" : "medium"
        });
      }
    }

    await writeJson(path.join(runRoot, "evidence.json"), evidence);
    return evidence;
  }

  async emitArtifactEvents({ runRoot, runId, sequence, onEvent = null }) {
    const artifactRoot = path.join(runRoot, "workspace", "artifacts");
    if (!(await pathExists(artifactRoot))) return sequence;
    for (const file of await walkFiles(artifactRoot)) {
      const uri = path.relative(runRoot, file).replaceAll("\\", "/");
      await this.appendEvent({
        runRoot,
        onEvent,
        event: this.event(runId, sequence++, "artifact.created", "external-codex-adapter", {
          uri,
          source: "workspace_artifacts"
        })
      });
    }
    return sequence;
  }

  async start({
    objective,
    objectiveRaw,
    repoRoot,
    runId,
    prompt = null,
    promptFactory = null,
    timeoutMs = 120000,
    onEvent = null
  }) {
    const context = await this.prepareRun({ objective, objectiveRaw, repoRoot, runId, prompt, promptFactory });
    const {
      commandSpec,
      runRoot,
      workspace,
      workspaceArtifactsDir,
      runArtifactsDir,
      runId: actualRunId
    } = context;
    let sequence = 1000;
    let cancelled = false;
    let stdoutBuffer = "";
    let mappedEvents = 0;
    let parseFailureEmitted = false;
    const pendingWrites = [];

    const manifestPath = path.join(runRoot, "manifest.json");
    const manifest = await readJson(manifestPath);
    manifest.runtime.kind = "external_codex_cli";
    manifest.runtime.codex_source = "stock";
    manifest.status = "running";
    manifest.summary.dry_run = false;
    manifest.summary.codex_execution = true;
    manifest.summary.agent_workspace = path.relative(repoRoot, workspace).replaceAll("\\", "/");
    manifest.summary.agent_artifacts_dir = path.relative(repoRoot, workspaceArtifactsDir).replaceAll("\\", "/");
    manifest.summary.run_artifacts_dir = path.relative(repoRoot, runArtifactsDir).replaceAll("\\", "/");
    manifest.updated_at = new Date().toISOString();
    await writeJson(manifestPath, manifest);

    await this.appendEvent({
      runRoot,
      onEvent,
      event: this.event(actualRunId, sequence++, "run.started", "external-codex-adapter", {
        runtime: "external_codex_cli",
        workspace: manifest.summary.agent_workspace
      })
    });
    await this.appendEvent({
      runRoot,
      onEvent,
      event: this.event(actualRunId, sequence++, "dashboard.action", "external-codex-adapter", {
        action: "codex_cli_spawned"
      })
    });

    const stdoutLog = createWriteStream(path.join(runRoot, "logs", "external-codex.stdout.log"), { flags: "w" });
    const stderrLog = createWriteStream(path.join(runRoot, "logs", "external-codex.stderr.log"), { flags: "w" });
    const rawCodexLog = createWriteStream(path.join(runRoot, "codex-events.jsonl"), { flags: "w" });

    const child = spawn(commandSpec.command, commandSpec.args, {
      cwd: repoRoot,
      shell: process.platform === "win32" && commandSpec.command.endsWith(".cmd"),
      windowsHide: true,
      env: {
        ...process.env,
        ARL_RUN_ID: actualRunId,
        ARL_RUN_ROOT: runRoot,
        ARL_WORKSPACE_ROOT: workspace,
        ARL_ARTIFACTS_DIR: workspaceArtifactsDir,
        ARL_WORKSPACE_ARTIFACTS_DIR: workspaceArtifactsDir,
        ARL_RUN_ARTIFACTS_DIR: runArtifactsDir
      }
    });

    const processLine = async (line) => {
      if (!line.trim()) return;
      rawCodexLog.write(`${line}\n`);
      let raw;
      try {
        raw = JSON.parse(line);
      } catch (error) {
        if (parseFailureEmitted) return;
        parseFailureEmitted = true;
        await this.appendEvent({
          runRoot,
          onEvent,
          event: this.event(actualRunId, sequence++, "runtime.codex_event_parse_failed", "external-codex-adapter", {
            message: error.message,
            raw: line
          })
        });
        return;
      }
      const mapped = mapCodexEvent(raw, actualRunId, sequence++);
      mapped.payload = { raw };
      mappedEvents += 1;
      await this.appendEvent({ runRoot, onEvent, event: mapped });
    };

    child.stdout.on("data", (chunk) => {
      const text = chunk.toString("utf8");
      stdoutLog.write(text);
      stdoutBuffer += text;
      const lines = stdoutBuffer.split(/\r?\n/);
      stdoutBuffer = lines.pop() ?? "";
      for (const line of lines) pendingWrites.push(processLine(line));
    });

    child.stderr.on("data", (chunk) => {
      const text = chunk.toString("utf8");
      stderrLog.write(text);
      if (text.trim()) {
        pendingWrites.push(this.appendEvent({
          runRoot,
          onEvent,
          event: this.event(actualRunId, sequence++, "runtime.stderr", "external-codex-adapter", { text })
        }));
      }
    });

    if (commandSpec.input) {
      child.stdin.end(commandSpec.input);
    } else {
      child.stdin.end();
    }

    let timeout = null;
    if (timeoutMs > 0) {
      timeout = setTimeout(() => {
        cancelled = true;
        this.killChild(child);
      }, timeoutMs);
      timeout.unref?.();
    }

    const promise = new Promise((resolve) => {
      child.once("error", async (error) => {
        await this.appendEvent({
          runRoot,
          onEvent,
          event: this.event(actualRunId, sequence++, "run.failed", "external-codex-adapter", {
            error: error.message
          })
        });
      });
      child.once("close", async (code, signal) => {
        if (timeout) clearTimeout(timeout);
        if (stdoutBuffer.trim()) pendingWrites.push(processLine(stdoutBuffer));
        await Promise.all(pendingWrites);
        stdoutLog.end();
        stderrLog.end();
        rawCodexLog.end();
        await Promise.all([
          new Promise((streamResolve) => stdoutLog.once("finish", streamResolve)),
          new Promise((streamResolve) => stderrLog.once("finish", streamResolve)),
          new Promise((streamResolve) => rawCodexLog.once("finish", streamResolve))
        ]);

        const finalManifest = await readJson(manifestPath);
        finalManifest.status = cancelled ? "cancelled" : code === 0 ? "completed" : "failed";
        finalManifest.summary.external_exit_code = code;
        finalManifest.summary.external_signal = signal;
        finalManifest.summary.codex_events_mapped = mappedEvents;
        finalManifest.updated_at = new Date().toISOString();
        await writeJson(manifestPath, finalManifest);

        const evidence = await readJson(path.join(runRoot, "evidence.json"));
        evidence.push({
          evidence_id: "evidence_external_stdout",
          run_id: actualRunId,
          type: "codex_event",
          summary: `External Codex stdout captured with exit code ${code}.`,
          uri: "logs/external-codex.stdout.log",
          hash: await sha256File(path.join(runRoot, "logs", "external-codex.stdout.log")),
          created_at: new Date().toISOString(),
          producer: "external-codex-adapter",
          strength: code === 0 ? "medium" : "weak"
        });
        await writeJson(path.join(runRoot, "evidence.json"), evidence);

        await this.collectAgentArtifacts({ runRoot, runId: actualRunId });
        sequence = await this.emitArtifactEvents({ runRoot, runId: actualRunId, sequence, onEvent });
        const terminalType = cancelled ? "run.cancelled" : code === 0 ? "run.completed" : "run.failed";
        await this.appendEvent({
          runRoot,
          onEvent,
          event: this.event(actualRunId, sequence++, terminalType, "external-codex-adapter", {
            exit_code: code,
            signal
          })
        });
        let verification = null;
        try {
          verification = await refreshRunArtifacts({ runRoot, objective, manifest: finalManifest });
        } catch (error) {
          await this.appendEvent({
            runRoot,
            onEvent,
            event: this.event(actualRunId, sequence++, "run.finalize_failed", "external-codex-adapter", {
              error: error.message
            })
          });
        }

        resolve({
          ...context,
          command: commandSpec.command,
          args: commandSpec.args,
          exitCode: code,
          signal,
          cancelled,
          mappedEvents,
          verification
        });
      });
    });

    return {
      ...context,
      command: commandSpec.command,
      args: commandSpec.args,
      child,
      promise,
      cancel: (reason = "cancelled by user") => {
        cancelled = true;
        this.killChild(child);
        void this.appendEvent({
          runRoot,
          onEvent,
          event: this.event(actualRunId, sequence++, "run.cancel_requested", "external-codex-adapter", { reason })
        });
      }
    };
  }

  killChild(child) {
    if (!child.pid) return;
    try {
      child.kill();
    } catch {
      // Fall through to the platform-specific process-tree kill below.
    }
    if (process.platform === "win32") {
      spawnSync("taskkill", ["/PID", String(child.pid), "/T", "/F"], {
        stdio: "ignore",
        windowsHide: true
      });
    }
  }

  async run({ objective, objectiveRaw, repoRoot, runId, prompt = null, promptFactory = null, timeoutMs = 120000 }) {
    const foundation = await this.prepareRun({ objective, objectiveRaw, repoRoot, runId, prompt, promptFactory });
    const runRoot = foundation.runRoot;
    const workspace = foundation.workspace;
    const runArtifactsDir = foundation.runArtifactsDir;
    const workspaceArtifactsDir = foundation.workspaceArtifactsDir;
    const { command, args, input } = foundation.commandSpec;
    const result = spawnSync(command, args, {
      cwd: repoRoot,
      encoding: "utf8",
      input,
      timeout: timeoutMs,
      shell: process.platform === "win32" && command.endsWith(".cmd"),
      env: {
        ...process.env,
        ARL_RUN_ID: foundation.runId,
        ARL_RUN_ROOT: runRoot,
        ARL_WORKSPACE_ROOT: workspace,
        ARL_ARTIFACTS_DIR: workspaceArtifactsDir,
        ARL_WORKSPACE_ARTIFACTS_DIR: workspaceArtifactsDir,
        ARL_RUN_ARTIFACTS_DIR: runArtifactsDir
      }
    });

    await writeText(path.join(runRoot, "logs", "external-codex.stdout.log"), result.stdout ?? "");
    await writeText(path.join(runRoot, "logs", "external-codex.stderr.log"), result.stderr ?? "");

    let mapped = [];
    try {
      const rawEvents = parseCodexJsonl(result.stdout ?? "");
      await writeText(path.join(runRoot, "codex-events.jsonl"), rawEvents.map((event) => JSON.stringify(event)).join("\n") + (rawEvents.length ? "\n" : ""));
      mapped = rawEvents.map((event, index) => {
        const mappedEvent = mapCodexEvent(event, foundation.runId, index + 1000);
        mappedEvent.payload = { raw: event };
        return mappedEvent;
      });
      for (const event of mapped) {
        await appendJsonl(path.join(runRoot, "events.jsonl"), event);
      }
    } catch (error) {
      await appendJsonl(path.join(runRoot, "events.jsonl"), {
        event_id: "event_external_parse_failure",
        run_id: foundation.runId,
        sequence: 999,
        timestamp: new Date().toISOString(),
        type: "runtime.codex_event_parse_failed",
        producer: "external-codex-adapter",
        payload: { message: error.message }
      });
    }

    const manifest = await readJson(path.join(runRoot, "manifest.json"));
    manifest.runtime.kind = "external_codex_cli";
    manifest.runtime.codex_source = "stock";
    manifest.status = result.status === 0 ? "completed" : "failed";
    manifest.summary.dry_run = false;
    manifest.summary.codex_execution = true;
    manifest.summary.external_exit_code = result.status;
    manifest.summary.codex_events_mapped = mapped.length;
    manifest.summary.agent_workspace = path.relative(repoRoot, workspace).replaceAll("\\", "/");
    manifest.summary.agent_artifacts_dir = path.relative(repoRoot, workspaceArtifactsDir).replaceAll("\\", "/");
    manifest.summary.run_artifacts_dir = path.relative(repoRoot, runArtifactsDir).replaceAll("\\", "/");
    manifest.updated_at = new Date().toISOString();
    await writeJson(path.join(runRoot, "manifest.json"), manifest);

    const evidence = await readJson(path.join(runRoot, "evidence.json"));
    evidence.push({
      evidence_id: "evidence_external_stdout",
      run_id: foundation.runId,
      type: "codex_event",
      summary: `External Codex stdout captured with exit code ${result.status}.`,
      uri: "logs/external-codex.stdout.log",
      hash: await sha256File(path.join(runRoot, "logs", "external-codex.stdout.log")),
      created_at: new Date().toISOString(),
      producer: "external-codex-adapter",
      strength: result.status === 0 ? "medium" : "weak"
    });
    await writeJson(path.join(runRoot, "evidence.json"), evidence);
    await this.collectAgentArtifacts({ runRoot, runId: foundation.runId });
    const verification = await refreshRunArtifacts({ runRoot, objective, manifest });

    return {
      ...foundation,
      command,
      args,
      exitCode: result.status,
      stdout: result.stdout ?? "",
      stderr: result.stderr ?? "",
      mappedEvents: mapped,
      verification
    };
  }
}
