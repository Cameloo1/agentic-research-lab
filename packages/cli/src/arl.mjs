#!/usr/bin/env node
import path from "node:path";
import { readdir } from "node:fs/promises";
import {
  appendJsonl,
  DryRunRuntimeAdapter,
  ExternalCodexExecAdapter,
  OpenRouterRuntimeAdapter,
  computeEvidenceHealth,
  checkPreflight,
  checkForUpdates,
  createBundleManifest,
  createLocalReleasePackage,
  loadObjective,
  locateRuntimeBinary,
  planLocalReleasePackage,
  readJson,
  readText,
  validateBundle,
  validateLedgerIntegrity,
  validateObjective,
  verifyRun,
  verifyLocalReleasePackage,
  writeJson
} from "../../core/src/index.mjs";
import { pathExists } from "../../core/src/fs-utils.mjs";
import { startDashboardServer } from "./dashboard-server.mjs";
import {
  runAppServerObjective,
  runArlCodexdObjective,
  runBundledCodexObjective,
  runOpenRouterAgentObjective
} from "../../../services/orchestrator/src/run-manager.mjs";
import { runFreeformAgentPrompt } from "../../../services/orchestrator/src/freeform-agent-runner.mjs";
import { runMultiAgentFixture } from "../../../services/orchestrator/src/multi-agent-runner.mjs";
import { listApprovalRequests, respondApprovalRequest } from "../../../services/orchestrator/src/approval-store.mjs";

function usage() {
  return `arl commands:
  arl doctor
  arl preflight [--release-root <dir>] [--json]
  arl init
  arl objective validate <objective.yaml>
  arl run --dry-run <objective.yaml>
  arl run --runtime app-server-shim <objective.yaml>
  arl run --runtime bundled-codex <objective.yaml>
  arl run --runtime arl-codexd <objective.yaml>
  arl run --runtime multi-agent-shim <objective.yaml>
  arl run --runtime openrouter <objective.yaml> [--model <model>] [--reasoning <effort>]
  arl run --runtime openrouter-agent <objective.yaml> [--model <model>] [--reasoning <effort>]
  arl run --runtime external-codex <objective.yaml>
  arl agent run <prompt text>
  arl runs list
  arl runs show <run_id>
  arl runs replay <run_id>
  arl runs cancel <run_id> [reason]
  arl approvals list [--pending]
  arl approvals respond <approval_id> <approve_once|approve_for_run|deny> [reason]
  arl evidence check <run_id>
  arl verify <run_id>
  arl report open <run_id>
  arl bundle create <run_id>
  arl bundle validate <run_id>
  arl runtime doctor
  arl runtime versions
  arl runtime install <version>
  arl runtime pin <version>
  arl codex upstream-status
  arl codex patch-status
  arl dashboard dev [--port <port>]
  arl release package [--out <dir>] [--dry-run] [--verify]
  arl release verify <release_root>
  arl release update-check [--manifest <path-or-url>] [--current-version <version>] [--json]`;
}

async function loadLocalEnv(repoRoot) {
  for (const name of [".env.local", ".env"]) {
    const envPath = path.join(repoRoot, name);
    if (!(await pathExists(envPath))) continue;
    const content = await import("../../core/src/index.mjs").then(({ readText }) => readText(envPath));
    for (const line of content.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      const separator = trimmed.indexOf("=");
      if (separator === -1) continue;
      const key = trimmed.slice(0, separator).trim();
      let value = trimmed.slice(separator + 1).trim();
      if ((value.startsWith("\"") && value.endsWith("\"")) || (value.startsWith("'") && value.endsWith("'"))) {
        value = value.slice(1, -1);
      }
      if (key && process.env[key] === undefined) {
        process.env[key] = value;
      }
    }
  }
}

async function doctor(repoRoot) {
  const localRg = path.join(repoRoot, ".codex-tools", "rg.exe");
  const upstreamRev = path.join(repoRoot, "upstream", "openai-codex.rev");
  const runtimeExec = await locateRuntimeBinary(repoRoot, "arl-codex-exec");
  const runtimeDaemon = await locateRuntimeBinary(repoRoot, "arl-codexd");
  const checks = [
    ["workspace", await pathExists(repoRoot), true],
    ["schemas", await pathExists(path.join(repoRoot, "schemas", "objective.schema.json")), true],
    ["local_rg", await pathExists(localRg), await pathExists(path.join(repoRoot, ".codex-tools"))],
    ["upstream_codex_pin", await pathExists(upstreamRev), true],
    ["dry_run_adapter", true, true],
    ["arl_codex_exec_binary", Boolean(runtimeExec), true],
    ["arl_codexd_binary", Boolean(runtimeDaemon), true],
    ["codex_execution_default_disabled", false, false]
  ];
  for (const [name, actual, expected] of checks) {
    console.log(`${actual === expected ? "ok" : "missing"} ${name}`);
  }
  return checks.every(([, actual, expected]) => actual === expected);
}

async function validateCommand(repoRoot, objectivePath) {
  const loaded = await loadObjective(objectivePath);
  const result = await validateObjective(loaded.data, repoRoot);
  if (!result.valid) {
    console.error(result.errors.join("\n"));
    return false;
  }
  console.log(`valid objective ${loaded.data.id}`);
  return true;
}

async function runCommand(repoRoot, args) {
  const dryRun = args.includes("--dry-run");
  const runtimeIndex = args.indexOf("--runtime");
  const runtime = runtimeIndex === -1 ? (dryRun ? "dry_run" : null) : args[runtimeIndex + 1];
  const valueFlags = new Set(["--runtime", "--model", "--endpoint", "--reasoning"]);
  const positionals = [];
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];
    if (valueFlags.has(arg)) {
      index += 1;
    } else if (!arg.startsWith("--")) {
      positionals.push(arg);
    }
  }
  const objectivePath = positionals[positionals.length - 1];
  if (!objectivePath || objectivePath.startsWith("--")) {
    console.error("missing objective path");
    return false;
  }
  const loaded = await loadObjective(objectivePath);
  const validation = await validateObjective(loaded.data, repoRoot);
  if (!validation.valid) {
    console.error(validation.errors.join("\n"));
    return false;
  }
  if (dryRun || runtime === "dry_run") {
    const adapter = new DryRunRuntimeAdapter();
    const result = await adapter.run({ objective: loaded.data, objectiveRaw: loaded.raw, repoRoot });
    console.log(`run_id=${result.runId}`);
    console.log(`run_root=${path.relative(repoRoot, result.runRoot)}`);
    console.log(`evidence_health=${result.evidenceHealth.label}`);
    return true;
  }
  if (runtime === "app-server-shim") {
    const result = await runAppServerObjective(objectivePath, repoRoot);
    console.log(`run_id=${result.runId}`);
    console.log(`run_root=${path.relative(repoRoot, result.runRoot)}`);
    console.log(`runtime=app_server_shim`);
    console.log(`thread_id=${result.appServer.thread_id}`);
    console.log(`streamed_notifications=${result.appServer.notification_count}`);
    return true;
  }
  if (runtime === "bundled-codex") {
    const result = await runBundledCodexObjective(objectivePath, repoRoot);
    console.log(`run_id=${result.runId}`);
    console.log(`run_root=${path.relative(repoRoot, result.runRoot)}`);
    console.log(`runtime=bundled_upstream_codex`);
    console.log(`runtime_name=${result.runtimeInfo.runtime_name}`);
    console.log(`verifier=${result.verification.verifierReport.status}`);
    return result.verification.verifierReport.status !== "failed";
  }
  if (runtime === "arl-codexd") {
    const result = await runArlCodexdObjective(objectivePath, repoRoot);
    console.log(`run_id=${result.runId}`);
    console.log(`run_root=${path.relative(repoRoot, result.runRoot)}`);
    console.log(`runtime=arl_codexd`);
    console.log(`thread_id=${result.appServer.thread_id}`);
    console.log(`streamed_notifications=${result.appServer.notification_count}`);
    console.log(`verifier=${result.verification.verifierReport.status}`);
    return result.verification.verifierReport.status !== "failed";
  }
  if (runtime === "multi-agent-shim") {
    const result = await runMultiAgentFixture(objectivePath, repoRoot);
    console.log(`run_id=${result.runId}`);
    console.log(`run_root=${path.relative(repoRoot, result.runRoot)}`);
    console.log(`runtime=multi_agent_app_server_shim`);
    console.log(`agents=${result.agents.length}`);
    console.log(`handoffs=${result.handoffs.length}`);
    console.log(`verifier=${result.verification.verifierReport.status}`);
    return result.verification.verifierReport.status !== "failed";
  }
  if (runtime === "openrouter") {
    const model = flagValue(args, "--model") ?? process.env.OPENROUTER_MODEL;
    const endpoint = flagValue(args, "--endpoint") ?? process.env.OPENROUTER_BASE_URL;
    const reasoningEffort = flagValue(args, "--reasoning");
    const adapter = new OpenRouterRuntimeAdapter({ model, endpoint });
    const located = adapter.locate();
    if (!located.found) {
      console.error(`missing OpenRouter runtime input: ${located.missing.join(", ")}`);
      return false;
    }
    const result = await adapter.run({ objective: loaded.data, objectiveRaw: loaded.raw, repoRoot, reasoningEffort });
    console.log(`run_id=${result.runId}`);
    console.log(`run_root=${path.relative(repoRoot, result.runRoot)}`);
    console.log(`runtime=openrouter_model`);
    console.log(`model=${result.manifest.runtime.openrouter_model}`);
    console.log(`verifier=${result.verification.verifierReport.status}`);
    return result.verification.verifierReport.status !== "failed";
  }
  if (runtime === "openrouter-agent" || runtime === "openrouter_agent") {
    const model = flagValue(args, "--model") ?? process.env.OPENROUTER_MODEL;
    const endpoint = flagValue(args, "--endpoint") ?? process.env.OPENROUTER_BASE_URL;
    const reasoningEffort = flagValue(args, "--reasoning");
    const result = await runOpenRouterAgentObjective(objectivePath, repoRoot, {
      model,
      endpoint,
      reasoningEffort
    });
    console.log(`run_id=${result.runId}`);
    console.log(`run_root=${path.relative(repoRoot, result.runRoot)}`);
    console.log(`runtime=openrouter_single_agent`);
    console.log(`model=${result.manifest.runtime.openrouter_model}`);
    console.log(`agent_id=${result.agent.agent_id}`);
    console.log(`verifier=${result.verification.verifierReport.status}`);
    return result.verification.verifierReport.status !== "failed";
  }
  if (runtime === "external-codex") {
    const adapter = new ExternalCodexExecAdapter();
    const located = adapter.locate();
    if (!located.found) {
      console.error("external Codex runtime not found or not usable");
      return false;
    }
    const result = await adapter.run({ objective: loaded.data, objectiveRaw: loaded.raw, repoRoot });
    console.log(`external Codex found: ${located.version}`);
    console.log(`run_id=${result.runId}`);
    console.log(`run_root=${path.relative(repoRoot, result.runRoot)}`);
    console.log(`exit_code=${result.exitCode}`);
    console.log(`mapped_events=${result.mappedEvents.length}`);
    return result.exitCode === 0;
  }
  console.error(`unsupported runtime: ${runtime ?? "none"}`);
  return false;
}

async function runsList(repoRoot) {
  const runsRoot = path.join(repoRoot, ".arl", "runs");
  if (!(await pathExists(runsRoot))) {
    console.log("no runs");
    return true;
  }
  const runs = await readdir(runsRoot);
  for (const run of runs.sort()) console.log(run);
  return true;
}

async function runsShow(repoRoot, runId) {
  const manifestPath = path.join(repoRoot, ".arl", "runs", runId, "manifest.json");
  if (!(await pathExists(manifestPath))) {
    console.error(`run not found: ${runId}`);
    return false;
  }
  console.log(JSON.stringify(await readJson(manifestPath), null, 2));
  return true;
}

async function runsReplay(repoRoot, runId) {
  const runRoot = path.join(repoRoot, ".arl", "runs", runId);
  const manifestPath = path.join(runRoot, "manifest.json");
  if (!(await pathExists(manifestPath))) {
    console.error(`run not found: ${runId}`);
    return false;
  }
  const manifest = await readJson(manifestPath);
  const eventsPath = path.join(runRoot, "events.jsonl");
  const eventsText = await readText(eventsPath);
  const events = eventsText.split(/\r?\n/).filter((line) => line.trim().length > 0);
  const verifier = await verifyRun(runRoot);
  const ledger = await validateLedgerIntegrity(runRoot);
  let bundle = { valid: false, errors: ["bundle_manifest.json missing"] };
  if (await pathExists(path.join(runRoot, "bundle_manifest.json"))) {
    bundle = await validateBundle(runRoot);
  }
  console.log(`run_id=${manifest.run_id ?? runId}`);
  console.log(`status=${manifest.status ?? "unknown"}`);
  console.log(`runtime=${manifest.runtime?.kind ?? "unknown"}`);
  console.log(`events=${events.length}`);
  console.log(`ledger=${ledger.valid ? "valid" : "invalid"}`);
  console.log(`verifier=${verifier.status}`);
  console.log(`bundle=${bundle.valid ? "valid" : "missing_or_invalid"}`);
  if (!ledger.valid && ledger.errors.length > 0) console.log(`ledger_errors=${ledger.errors.join("; ")}`);
  if (!bundle.valid && bundle.errors.length > 0) console.log(`bundle_errors=${bundle.errors.join("; ")}`);
  return verifier.status !== "failed" && ledger.valid;
}

async function runsCancel(repoRoot, runId, reason = "cancelled by user") {
  const runRoot = path.join(repoRoot, ".arl", "runs", runId);
  const manifestPath = path.join(runRoot, "manifest.json");
  if (!(await pathExists(manifestPath))) {
    console.error(`run not found: ${runId}`);
    return false;
  }
  const manifest = await readJson(manifestPath);
  manifest.status = "cancelled";
  manifest.updated_at = new Date().toISOString();
  manifest.cancellation = {
    reason,
    cancelled_at: manifest.updated_at
  };
  await writeJson(manifestPath, manifest);
  await appendJsonl(path.join(runRoot, "events.jsonl"), {
    event_id: `event_cancel_${Date.now()}`,
    run_id: runId,
    sequence: -1,
    timestamp: manifest.updated_at,
    type: "run.cancelled",
    producer: "arl-cli",
    payload: { reason }
  });
  console.log(`cancelled=${runId}`);
  return true;
}

async function approvalsList(repoRoot, args) {
  const approvals = await listApprovalRequests(repoRoot, { includeDecided: !args.includes("--pending") });
  if (approvals.length === 0) {
    console.log("no approvals");
    return true;
  }
  for (const approval of approvals) {
    console.log([
      approval.approval_id,
      approval.status,
      approval.risk_level,
      approval.command_or_tool,
      approval.policy_reason
    ].filter(Boolean).join("\t"));
  }
  return true;
}

async function approvalsRespond(repoRoot, approvalId, decision, reason = "cli decision") {
  if (!approvalId || !decision) {
    console.error("usage: arl approvals respond <approval_id> <approve_once|approve_for_run|deny> [reason]");
    return false;
  }
  const approval = await respondApprovalRequest(repoRoot, approvalId, decision, reason);
  console.log(`approval_id=${approval.approval_id}`);
  console.log(`status=${approval.status}`);
  console.log(`decided_at=${approval.decided_at}`);
  return true;
}

async function evidenceCheck(repoRoot, runId) {
  const runRoot = path.join(repoRoot, ".arl", "runs", runId);
  const claims = await readJson(path.join(runRoot, "claims.json"));
  const evidence = await readJson(path.join(runRoot, "evidence.json"));
  const health = await computeEvidenceHealth({ claims, evidence, runRoot });
  console.log(JSON.stringify(health, null, 2));
  return health.label !== "invalid";
}

async function verifyCommand(repoRoot, runId) {
  const report = await verifyRun(path.join(repoRoot, ".arl", "runs", runId));
  console.log(JSON.stringify(report, null, 2));
  return report.status !== "failed";
}

async function reportOpen(repoRoot, runId) {
  const reportPath = path.join(repoRoot, ".arl", "runs", runId, "report.md");
  if (!(await pathExists(reportPath))) {
    console.error(`report not found: ${runId}`);
    return false;
  }
  console.log(`report_path=${path.relative(repoRoot, reportPath)}`);
  console.log(await readText(reportPath));
  return true;
}

async function bundleCommand(repoRoot, action, runId) {
  const runRoot = path.join(repoRoot, ".arl", "runs", runId);
  if (!(await pathExists(path.join(runRoot, "manifest.json")))) {
    console.error(`run not found: ${runId}`);
    return false;
  }
  if (action === "create") {
    const manifest = await createBundleManifest(runRoot);
    console.log(`bundle_manifest=${path.relative(repoRoot, path.join(runRoot, "bundle_manifest.json"))}`);
    console.log(`files=${manifest.files.length}`);
    return true;
  }
  if (action === "validate") {
    const result = await validateBundle(runRoot);
    console.log(`valid=${result.valid}`);
    if (result.errors.length > 0) console.log(`errors=${result.errors.join("; ")}`);
    return result.valid;
  }
  console.error("usage: arl bundle <create|validate> <run_id>");
  return false;
}

function runtimePaths(repoRoot) {
  const root = path.join(repoRoot, ".arl", "runtime");
  return {
    root,
    installed: path.join(root, "installed.json"),
    pinned: path.join(root, "pinned.json"),
    exec: null,
    daemon: null
  };
}

async function runtimeInstall(repoRoot, version) {
  if (!version) {
    console.error("usage: arl runtime install <version>");
    return false;
  }
  const paths = runtimePaths(repoRoot);
  const execBinary = await locateRuntimeBinary(repoRoot, "arl-codex-exec");
  const daemonBinary = await locateRuntimeBinary(repoRoot, "arl-codexd");
  if (!execBinary || !daemonBinary) {
    console.error("runtime binaries missing; run npm.cmd test or npm.cmd run runtime:build first");
    return false;
  }
  await writeJson(paths.installed, {
    version,
    installed_at: new Date().toISOString(),
    upstream_codex_commit: "163eac9306e86b38c5ab3986eefd5fd3be616b06",
    arl_patchset: "0.1.0",
    binaries: {
      arl_codex_exec: path.relative(repoRoot, execBinary).replaceAll("\\", "/"),
      arl_codexd: path.relative(repoRoot, daemonBinary).replaceAll("\\", "/")
    }
  });
  console.log(`installed_runtime=${version}`);
  console.log(`manifest=${path.relative(repoRoot, paths.installed)}`);
  return true;
}

async function runtimePin(repoRoot, version) {
  if (!version) {
    console.error("usage: arl runtime pin <version>");
    return false;
  }
  const paths = runtimePaths(repoRoot);
  let installed = null;
  if (await pathExists(paths.installed)) installed = await readJson(paths.installed);
  if (installed?.version !== version) {
    console.error(`runtime version is not installed: ${version}`);
    return false;
  }
  await writeJson(paths.pinned, {
    version,
    pinned_at: new Date().toISOString(),
    source_manifest: path.relative(repoRoot, paths.installed).replaceAll("\\", "/")
  });
  console.log(`pinned_runtime=${version}`);
  console.log(`manifest=${path.relative(repoRoot, paths.pinned)}`);
  return true;
}

async function runtimeVersions(repoRoot) {
  const paths = runtimePaths(repoRoot);
  const execBinary = await locateRuntimeBinary(repoRoot, "arl-codex-exec");
  const daemonBinary = await locateRuntimeBinary(repoRoot, "arl-codexd");
  console.log("dry_run: built-in");
  console.log(`app_server_shim: ${daemonBinary ? path.relative(repoRoot, daemonBinary).replaceAll("\\", "/") : "missing"}`);
  console.log(`bundled_upstream_codex: ${execBinary ? path.relative(repoRoot, execBinary).replaceAll("\\", "/") : "missing"}`);
  console.log(`arl_codexd: ${daemonBinary ? path.relative(repoRoot, daemonBinary).replaceAll("\\", "/") : "missing"}`);
  console.log(`multi_agent_shim: ${daemonBinary ? path.relative(repoRoot, daemonBinary).replaceAll("\\", "/") : "missing"}`);
  console.log(`openrouter_model: ${process.env.OPENROUTER_MODEL ?? "openai/gpt-5.4-mini"}`);
  console.log("upstream_codex: 163eac9306e86b38c5ab3986eefd5fd3be616b06");
  console.log("arl_patchset: 0.1.0");
  console.log(`arl-codex-exec: ${execBinary ? path.relative(repoRoot, execBinary).replaceAll("\\", "/") : "missing"}`);
  console.log(`arl-codexd: ${daemonBinary ? path.relative(repoRoot, daemonBinary).replaceAll("\\", "/") : "missing"}`);
  if (await pathExists(paths.installed)) {
    const installed = await readJson(paths.installed);
    console.log(`installed_runtime: ${installed.version}`);
  }
  if (await pathExists(paths.pinned)) {
    const pinned = await readJson(paths.pinned);
    console.log(`pinned_runtime: ${pinned.version}`);
  }
  return true;
}

async function codexPatchStatus(repoRoot, args) {
  const patchsetPath = path.join(repoRoot, "runtime", "arl-codex", "ARL_PATCHSET.json");
  if (!(await pathExists(patchsetPath))) {
    console.error("ARL patchset inventory missing");
    return false;
  }
  const patchset = await readJson(patchsetPath);
  if (args.includes("--json")) {
    console.log(JSON.stringify(patchset, null, 2));
    return true;
  }
  const patches = patchset.patches ?? [];
  const implemented = patches.filter((patch) => String(patch.status).startsWith("implemented")).length;
  console.log(`patchset=${patchset.patchset}`);
  console.log(`upstream_codex_commit=${patchset.upstream_codex_commit}`);
  console.log(`status=${patchset.status}`);
  console.log(`patches=${patches.length}`);
  console.log(`implemented=${implemented}`);
  if ((patchset.known_gaps ?? []).length > 0) {
    console.log(`known_gaps=${patchset.known_gaps.join("; ")}`);
  }
  return patches.length === 8;
}

function flagValue(args, flag) {
  const index = args.indexOf(flag);
  if (index === -1) return null;
  return args[index + 1] ?? null;
}

function oneLine(value) {
  return String(value ?? "")
    .replace(/\r?\n/g, " ")
    .trim();
}

async function preflightCommand(repoRoot, args) {
  const releaseRoot = flagValue(args, "--release-root");
  const result = await checkPreflight({ repoRoot, releaseRoot });
  if (args.includes("--json")) {
    console.log(JSON.stringify(result, null, 2));
    return true;
  }
  console.log(`release_root=${path.relative(repoRoot, result.release.path) || "."}`);
  console.log(`release_exists=${result.release.exists}`);
  console.log(`release_verified=${result.release.verified}`);
  console.log(`release_checked_files=${result.release.checked_files}`);
  console.log(`release_signing=${result.release.signing_status}`);
  console.log(`release_signing_required_for_local_dev=${result.signing.required_for_local_dev}`);
  console.log(`signing_ready=${result.signing.ready}`);
  console.log(`code_signing_certificates=${result.signing.certificate_count}`);
  if (!result.signing.ready) console.log(`signing_reason=${oneLine(result.signing.reason)}`);
  console.log(`openrouter_key_configured=${result.openrouter_live_smoke.key_configured}`);
  console.log(`openrouter_approval_required=${result.openrouter_live_smoke.approval_required}`);
  console.log(`openrouter_live_smoke_status=${result.openrouter_live_smoke.status}`);
  console.log(`openrouter_live_smoke_objective=${result.openrouter_live_smoke.required_objective_path}`);
  console.log(`openrouter_live_smoke_model=${result.openrouter_live_smoke.required_model}`);
  console.log(`openrouter_live_smoke_command=${result.openrouter_live_smoke.approval_command}`);
  console.log(`openrouter_live_smoke_helper_command=${result.openrouter_live_smoke.helper_command}`);
  if (result.openrouter_live_smoke.approval_required) {
    console.log(`openrouter_live_smoke_approval_text=${result.openrouter_live_smoke.approval_text}`);
  }
  if (result.openrouter_live_smoke.latest_run) {
    console.log(`openrouter_live_smoke_run=${result.openrouter_live_smoke.latest_run.run_id}`);
    console.log(`openrouter_live_smoke_recorded_model=${result.openrouter_live_smoke.latest_run.model}`);
  }
  const blocked =
    !result.release.verified ||
    result.openrouter_live_smoke.status !== "ready";
  console.log(`overall_status=${blocked ? "blocked" : "ready"}`);
  return true;
}

async function releasePackage(repoRoot, args) {
  const outRoot = flagValue(args, "--out");
  const dryRun = args.includes("--dry-run");
  const verify = args.includes("--verify");
  const signing = {};
  const signThumbprint = flagValue(args, "--sign-thumbprint");
  const timestampServer = flagValue(args, "--timestamp-server");
  if (signThumbprint) signing.certThumbprint = signThumbprint;
  if (timestampServer) signing.timestampServer = timestampServer;
  if (args.includes("--sign-include-binaries")) signing.includeBinaries = true;
  if (dryRun) {
    const plan = await planLocalReleasePackage({ repoRoot, outRoot });
    const missingRequired = plan.required.filter((entry) => !entry.present).map((entry) => entry.from);
    const missingOptional = plan.optional.filter((entry) => !entry.present).map((entry) => entry.from);
    console.log(`release_root=${path.relative(repoRoot, plan.release_root)}`);
    console.log(`required_inputs=${plan.required.length}`);
    console.log(`missing_required=${missingRequired.length === 0 ? "none" : missingRequired.join(",")}`);
    console.log(`missing_optional=${missingOptional.length === 0 ? "none" : missingOptional.join(",")}`);
    return missingRequired.length === 0;
  }
  const result = await createLocalReleasePackage({
    repoRoot,
    outRoot,
    signing: Object.keys(signing).length > 0 ? signing : null
  });
  const verification = verify ? await verifyLocalReleasePackage({ releaseRoot: result.release_root }) : null;
  console.log(`release_root=${path.relative(repoRoot, result.release_root)}`);
  console.log(`files=${result.manifest.files.length}`);
  console.log(`missing_optional=${result.missing_optional.length === 0 ? "none" : result.missing_optional.join(",")}`);
  console.log(`signing=${result.signing?.status ?? "unknown"}`);
  if (verification) {
    console.log(`verified=${verification.valid}`);
    console.log(`checked_files=${verification.checked_files}`);
    if (verification.errors.length > 0) console.log(`errors=${verification.errors.join("; ")}`);
  }
  return verification ? verification.valid : true;
}

async function releaseVerify(repoRoot, releaseRootArg) {
  const releaseRoot = releaseRootArg ? path.resolve(repoRoot, releaseRootArg) : path.join(repoRoot, "dist", "autoresearch-lab-0.1.0");
  const result = await verifyLocalReleasePackage({ releaseRoot });
  console.log(`release_root=${path.relative(repoRoot, releaseRoot)}`);
  console.log(`verified=${result.valid}`);
  console.log(`checked_files=${result.checked_files}`);
  console.log(`signing=${result.signing?.status ?? "unknown"}`);
  if (result.errors.length > 0) console.log(`errors=${result.errors.join("; ")}`);
  return result.valid;
}

async function releaseUpdateCheck(repoRoot, args) {
  const result = await checkForUpdates({
    repoRoot,
    manifestSource: flagValue(args, "--manifest"),
    currentVersion: flagValue(args, "--current-version")
  });
  if (args.includes("--json")) {
    console.log(JSON.stringify(result, null, 2));
    return result.status !== "unknown";
  }
  console.log(`status=${result.status}`);
  console.log(`update_available=${result.update_available}`);
  console.log(`current_version=${result.current_version ?? "unknown"}`);
  console.log(`latest_version=${result.latest_version ?? "unknown"}`);
  console.log(`channel=${result.channel ?? "unknown"}`);
  if (result.artifact?.verifier) console.log(`verifier=${result.artifact.verifier}`);
  if (result.reason) console.log(`reason=${oneLine(result.reason)}`);
  return result.status !== "unknown";
}

async function dashboardDev(repoRoot, args) {
  const portRaw = flagValue(args, "--port") ?? process.env.ARL_DASHBOARD_PORT ?? "4177";
  const port = Number(portRaw);
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    console.error(`invalid port: ${portRaw}`);
    return false;
  }
  const { server, url } = await startDashboardServer({ repoRoot, port });
  console.log(`dashboard_url=${url}`);
  console.log("Press Ctrl+C to stop.");
  process.once("SIGINT", () => server.close(() => process.exit(0)));
  process.once("SIGTERM", () => server.close(() => process.exit(0)));
  await new Promise((resolve) => server.once("close", resolve));
  return true;
}

async function agentRunCommand(repoRoot, args) {
  const prompt = args.join(" ").trim();
  if (!prompt) {
    console.error("usage: arl agent run <prompt text>");
    return false;
  }
  const result = await runFreeformAgentPrompt(prompt, repoRoot);
  console.log(`objective=${result.objectivePath}`);
  console.log(`run_id=${result.runId}`);
  console.log(`run_root=${path.relative(repoRoot, result.runRoot)}`);
  console.log(`runtime=external_codex_cli`);
  console.log(`exit_code=${result.exitCode}`);
  console.log(`mapped_events=${result.mappedEvents.length}`);
  console.log(`verifier=${result.verification.verifierReport.status}`);
  return result.exitCode === 0 && result.verification.verifierReport.status !== "failed";
}

async function main() {
  const repoRoot = process.cwd();
  await loadLocalEnv(repoRoot);
  const [command, subcommand, ...rest] = process.argv.slice(2);
  let ok = false;
  if (!command) {
    console.log(usage());
    ok = true;
  } else if (command === "doctor") {
    ok = await doctor(repoRoot);
  } else if (command === "preflight") {
    ok = await preflightCommand(repoRoot, [subcommand, ...rest].filter(Boolean));
  } else if (command === "init") {
    console.log("Autoresearch workspace already initialized by repository scaffold.");
    ok = true;
  } else if (command === "objective" && subcommand === "validate") {
    ok = await validateCommand(repoRoot, rest[0]);
  } else if (command === "run") {
    ok = await runCommand(repoRoot, [subcommand, ...rest].filter(Boolean));
  } else if (command === "agent" && subcommand === "run") {
    ok = await agentRunCommand(repoRoot, rest);
  } else if (command === "runs" && subcommand === "list") {
    ok = await runsList(repoRoot);
  } else if (command === "runs" && subcommand === "show") {
    ok = await runsShow(repoRoot, rest[0]);
  } else if (command === "runs" && subcommand === "replay") {
    ok = await runsReplay(repoRoot, rest[0]);
  } else if (command === "runs" && subcommand === "cancel") {
    ok = await runsCancel(repoRoot, rest[0], rest.slice(1).join(" ") || undefined);
  } else if (command === "approvals" && subcommand === "list") {
    ok = await approvalsList(repoRoot, rest);
  } else if (command === "approvals" && subcommand === "respond") {
    ok = await approvalsRespond(repoRoot, rest[0], rest[1], rest.slice(2).join(" ") || undefined);
  } else if (command === "evidence" && subcommand === "check") {
    ok = await evidenceCheck(repoRoot, rest[0]);
  } else if (command === "verify") {
    ok = await verifyCommand(repoRoot, subcommand);
  } else if (command === "report" && subcommand === "open") {
    ok = await reportOpen(repoRoot, rest[0]);
  } else if (command === "bundle" && (subcommand === "create" || subcommand === "validate")) {
    ok = await bundleCommand(repoRoot, subcommand, rest[0]);
  } else if (command === "runtime" && subcommand === "doctor") {
    ok = await doctor(repoRoot);
  } else if (command === "runtime" && subcommand === "versions") {
    ok = await runtimeVersions(repoRoot);
  } else if (command === "runtime" && subcommand === "install") {
    ok = await runtimeInstall(repoRoot, rest[0]);
  } else if (command === "runtime" && subcommand === "pin") {
    ok = await runtimePin(repoRoot, rest[0]);
  } else if (command === "codex" && subcommand === "upstream-status") {
    console.log("upstream/openai-codex pinned at 163eac9306e86b38c5ab3986eefd5fd3be616b06");
    ok = true;
  } else if (command === "codex" && subcommand === "patch-status") {
    ok = await codexPatchStatus(repoRoot, rest);
  } else if (command === "dashboard" && subcommand === "dev") {
    ok = await dashboardDev(repoRoot, rest);
  } else if (command === "release" && subcommand === "package") {
    ok = await releasePackage(repoRoot, rest);
  } else if (command === "release" && subcommand === "verify") {
    ok = await releaseVerify(repoRoot, rest[0]);
  } else if (command === "release" && subcommand === "update-check") {
    ok = await releaseUpdateCheck(repoRoot, rest);
  } else {
    console.error(usage());
  }
  process.exit(ok ? 0 : 1);
}

main().catch((error) => {
  console.error(error.stack ?? error.message);
  process.exit(1);
});
