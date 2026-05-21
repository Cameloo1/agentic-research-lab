const sampleDetail = {
  run_id: "no-run",
  objective_title: "No active run",
  objective: { id: "chat", title: "Codex CLI Research Agent", domain: "code", risk_level: "medium" },
  manifest: {
    run_id: "no-run",
    status: "idle",
    runtime: { kind: "external_codex_cli", codex_source: "stock" },
    summary: { codex_execution: true }
  },
  evidence_health: { label: "unknown", unknown_claims: 0 },
  claims: [],
  evidence: [],
  hypotheses: [],
  experiments: [],
  verifier_report: { status: "unknown", unsupported_claims: 0 },
  appserver_events: [],
  agent_threads: []
};

const samplePayload = { runs: [], selected: sampleDetail };

let currentObjectives = [];
let currentApprovals = [];
let currentRunId = null;
let currentEventSource = null;
let currentConsoleFilter = "all";
let consoleEvents = [];
let runStartBusy = false;

const runtimeModes = {
  external_codex_cli: { label: "Codex CLI sandbox", executesModel: true },
  dry_run: { label: "diagnostic no model", executesModel: false },
  app_server_shim: { label: "diagnostic fixture", executesModel: false },
  bundled_codex: { label: "diagnostic smoke", executesModel: false },
  bundled_upstream_codex: { label: "diagnostic smoke", executesModel: false },
  arl_codexd: { label: "diagnostic local shim", executesModel: false },
  multi_agent_shim: { label: "diagnostic fixture", executesModel: false },
  multi_agent_app_server_shim: { label: "diagnostic fixture", executesModel: false },
  openrouter_model: { label: "diagnostic model call", executesModel: true },
  openrouter_single_agent: { label: "diagnostic agent call", executesModel: true }
};

function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll("\"", "&quot;")
    .replaceAll("'", "&#039;");
}

function text(id, value) {
  const target = document.getElementById(id);
  if (target) target.textContent = value;
}

function runtimeLabel(runtime) {
  return runtimeModes[runtime]?.label ?? runtime ?? "unknown runtime";
}

function executionSummary(detail, runtimeFallback = "external_codex_cli") {
  const manifest = detail?.manifest ?? {};
  const summary = manifest.summary ?? detail?.summary ?? {};
  const runtime = manifest.runtime?.kind ?? detail?.runtime_kind ?? detail?.runtime ?? runtimeFallback;
  if (summary.codex_execution === true) return "Codex CLI execution";
  if (summary.model_execution === true) return "model execution";
  if (summary.bundled_runtime_smoke === true) return "runtime smoke only";
  if (summary.dry_run === true) return "dry run only";
  return runtimeLabel(runtime);
}

function renderList(id, rows, formatter) {
  const target = document.getElementById(id);
  if (!target) return;
  target.innerHTML = rows.length === 0 ? "<div class=\"empty\">None</div>" : rows.map(formatter).join("");
}

function unknownClaimCount(detail) {
  if (Number.isInteger(detail.evidence_health?.unknown_claims)) return detail.evidence_health.unknown_claims;
  return (detail.claims ?? []).filter((claim) => claim.status === "unknown" || claim.status === "not_tested").length;
}

function setRunBusy(busy) {
  runStartBusy = busy;
  document.getElementById("run-agent-prompt").disabled = busy;
  document.getElementById("stop-run").disabled = !busy || !currentRunId;
}

async function startError(response, label) {
  let detail = "";
  try {
    const payload = await response.json();
    detail = payload.error ?? payload.message ?? "";
  } catch {
    try {
      detail = await response.text();
    } catch {
      detail = "";
    }
  }
  return new Error(`${label} ${response.status}${detail ? `: ${detail}` : ""}`);
}

function runRows(runs) {
  return runs.map((run) => `
    <div class="run-row">
      <span>${escapeHtml(run.run_id)}</span>
      <b>${escapeHtml(run.status)}</b>
      <em>${escapeHtml(run.runtime_kind ?? "unknown")}</em>
    </div>
  `).join("");
}

function render(payload) {
  const runs = payload.runs ?? [];
  const detail = payload.selected ?? sampleDetail;
  if (!currentRunId && detail.run_id !== "no-run") currentRunId = detail.run_id;
  const activeRuns = runs.filter((run) => !["completed", "failed", "cancelled"].includes(run.status)).length;
  const completedRuns = runs.filter((run) => run.status === "completed").length;

  text("objective-title", detail.objective_title ?? detail.objective?.title ?? "Write a prompt, run Codex CLI, inspect artifacts.");
  text("runtime-mode", "external_codex_cli");
  text("active-runs", String(activeRuns));
  text("completed-runs", String(completedRuns));
  text("evidence-health", detail.evidence_health?.label ?? "unknown");
  text("unknown-claims", String(unknownClaimCount(detail)));

  document.getElementById("run-detail").innerHTML = `
    <dl>
      <dt>Run ID</dt><dd>${escapeHtml(detail.run_id)}</dd>
      <dt>Status</dt><dd>${escapeHtml(detail.manifest?.status ?? "unknown")}</dd>
      <dt>Run mode</dt><dd>${escapeHtml(executionSummary(detail))}</dd>
      <dt>Codex source</dt><dd>${escapeHtml(detail.manifest?.runtime?.codex_source ?? "unknown")}</dd>
      <dt>Workspace</dt><dd>${escapeHtml(detail.manifest?.summary?.agent_workspace ?? "unknown")}</dd>
    </dl>
  `;
  document.getElementById("run-list").innerHTML = runs.length === 0 ? "<div class=\"empty\">No runs yet</div>" : runRows(runs);
  document.getElementById("objective-detail-panel").innerHTML = `
    <dl>
      <dt>Objective</dt><dd>${escapeHtml(detail.objective?.title ?? detail.objective_title ?? "unknown")}</dd>
      <dt>Domain</dt><dd>${escapeHtml(detail.objective?.domain ?? "unknown")}</dd>
      <dt>Risk</dt><dd>${escapeHtml(detail.objective?.risk_level ?? "unknown")}</dd>
    </dl>
  `;

  renderList("evidence-health-detail", [
    { label: "label", value: detail.evidence_health?.label ?? "unknown" },
    { label: "unknowns", value: unknownClaimCount(detail) },
    { label: "claims", value: detail.claims?.length ?? 0 },
    { label: "evidence", value: detail.evidence?.length ?? 0 }
  ], (row) => `<div class="row"><b>${escapeHtml(row.label)}</b><span>${escapeHtml(row.value)}</span></div>`);
  renderList("claims", detail.claims ?? [], (claim) => `<div class="row"><b>${escapeHtml(claim.status)}</b><span>${escapeHtml(claim.text)}</span></div>`);
  renderList("evidence", detail.evidence ?? [], (item) => `<div class="row"><b>${escapeHtml(item.evidence_id)}</b><span>${escapeHtml(item.summary)} (${escapeHtml(item.strength)})</span></div>`);
  renderList("agents", detail.agent_threads ?? [], (agent) => `<div class="row"><b>${escapeHtml(agent.role)}</b><span>${escapeHtml(agent.thread_id ?? "no-thread")} ${escapeHtml(agent.output_mode ?? "")}</span></div>`);
  renderList("hypothesis-board", detail.hypotheses ?? [], (item) => `<div class="row"><b>${escapeHtml(item.status ?? item.id)}</b><span>${escapeHtml(item.text ?? item.summary ?? item.id)}</span></div>`);
  renderList("experiment-board", detail.experiments ?? [], (item) => `<div class="row"><b>${escapeHtml(item.status ?? item.id)}</b><span>${escapeHtml(item.text ?? item.summary ?? item.id)}</span></div>`);
  renderList("verifier-panel", [
    { label: "status", value: detail.verifier_report?.status ?? detail.manifest?.summary?.verifier_status ?? "unknown" },
    { label: "unsupported", value: detail.verifier_report?.unsupported_claims ?? "unknown" }
  ], (row) => `<div class="row"><b>${escapeHtml(row.label)}</b><span>${escapeHtml(row.value)}</span></div>`);
  renderList("settings-panel", [
    { label: "runtime", value: detail.manifest?.runtime?.kind ?? "unknown" },
    { label: "approvals", value: currentApprovals.length },
    { label: "live stream", value: window.location.protocol === "file:" ? "offline fixture" : "api" }
  ], (row) => `<div class="row"><b>${escapeHtml(row.label)}</b><span>${escapeHtml(row.value)}</span></div>`);
  if (currentRunId) loadArtifacts(currentRunId);
}

function eventLane(event) {
  const type = event.type ?? "";
  if (type.startsWith("command.")) return "commands";
  if (type.startsWith("artifact.")) return "artifacts";
  if (type.includes("thread")) return "subthreads";
  if (type.startsWith("run.") || type.startsWith("dashboard.") || type.includes("stderr") || type.includes("failed")) return "system";
  return "main";
}

function eventText(event) {
  const type = event.type ?? "event";
  const raw = event.payload?.raw ?? event.payload ?? {};
  if (type === "command.completed" || type === "command.started" || type === "command.updated") {
    return raw.item?.command ?? raw.command ?? raw.item?.aggregated_output ?? "command event";
  }
  if (type === "runtime.item_completed" || type === "runtime.item_updated" || type === "runtime.item_started") {
    return raw.item?.text ?? raw.item?.title ?? raw.item?.type ?? JSON.stringify(raw).slice(0, 220);
  }
  if (type === "runtime.stderr") return event.payload?.text?.trim() ?? "stderr";
  if (type === "artifact.created") return event.payload?.uri ?? "artifact created";
  if (type.startsWith("run.")) return event.payload?.error ?? event.payload?.reason ?? event.payload?.status ?? type;
  if (type === "dashboard.action") return event.payload?.action ?? "dashboard action";
  return raw.message ?? raw.type ?? JSON.stringify(raw).slice(0, 220);
}

function renderConsole() {
  const rows = consoleEvents.filter((event) => {
    if (currentConsoleFilter === "all" || currentConsoleFilter === "raw") return true;
    return eventLane(event) === currentConsoleFilter;
  });
  renderList("events", rows, (event) => {
    const lane = eventLane(event);
    if (currentConsoleFilter === "raw") {
      return `<pre class="console-raw">${escapeHtml(JSON.stringify(event, null, 2))}</pre>`;
    }
    return `
      <div class="console-event console-${escapeHtml(lane)}">
        <span class="console-lane">${escapeHtml(lane)}</span>
        <span class="console-type">${escapeHtml(event.type ?? "event")}</span>
        <span class="console-text">${escapeHtml(eventText(event))}</span>
      </div>
    `;
  });
  const stream = document.getElementById("events");
  stream.scrollTop = stream.scrollHeight;
}

function addConsoleEvent(event) {
  const key = event.event_id ?? `${event.type}:${event.sequence}:${event.timestamp}`;
  if (consoleEvents.some((item) => (item.event_id ?? `${item.type}:${item.sequence}:${item.timestamp}`) === key)) return;
  consoleEvents.push(event);
  renderConsole();
}

function startEventStream(runId, onEnd = null) {
  currentEventSource?.close();
  currentEventSource = null;
  if (!runId || !("EventSource" in window) || window.location.protocol === "file:") return false;
  const source = new EventSource(`/api/runs/${encodeURIComponent(runId)}/events/stream`);
  let ended = false;
  currentEventSource = source;
  function finish(status) {
    if (ended) return;
    ended = true;
    source.close();
    if (currentEventSource === source) currentEventSource = null;
    onEnd?.(status);
  }
  source.addEventListener("arl-event", (message) => {
    const event = JSON.parse(message.data);
    addConsoleEvent(event);
    if (event.type === "artifact.created" && currentRunId) loadArtifacts(currentRunId);
  });
  source.addEventListener("arl-stream-error", (message) => {
    try {
      const payload = JSON.parse(message.data);
      text("start-status", `failed ${payload.run_id}: ${payload.error}`);
    } catch {
      text("start-status", "stream failed");
    }
  });
  source.addEventListener("arl-stream-end", (message) => {
    let payload = {};
    try {
      payload = JSON.parse(message.data);
    } catch {
      payload = {};
    }
    finish(payload.status ?? "completed");
  });
  source.addEventListener("error", () => {
    if (!ended) finish("stream error");
  });
  return true;
}

function renderObjectives(objectives) {
  currentObjectives = objectives;
  const select = document.getElementById("objective-select");
  select.innerHTML = objectives.map((objective) => `<option value="${escapeHtml(objective.path)}">${escapeHtml(objective.title)}</option>`).join("");
}

async function loadObjectives() {
  try {
    const response = await fetch("/api/objectives", { headers: { accept: "application/json" } });
    if (!response.ok) throw new Error(`objectives ${response.status}`);
    const payload = await response.json();
    renderObjectives(payload.objectives ?? []);
  } catch {
    renderObjectives([{ title: sampleDetail.objective_title, path: "examples/objectives/code-bugfix.yaml" }]);
  }
}

function promptTitle(prompt) {
  return prompt.replace(/\s+/g, " ").trim().slice(0, 72) || `Saved objective ${new Date().toISOString()}`;
}

async function saveObjective() {
  const prompt = document.getElementById("agent-prompt").value.trim();
  if (!prompt) return;
  text("start-status", "saving");
  const title = document.getElementById("new-objective-title").value.trim() || promptTitle(prompt);
  const goal = document.getElementById("new-objective-goal").value.trim() || prompt;
  try {
    const response = await fetch("/api/objectives", {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify({
        title,
        goal,
        domain: document.getElementById("new-objective-domain").value,
        risk_level: document.getElementById("new-objective-risk").value,
        max_minutes: Number(document.getElementById("new-objective-minutes").value),
        max_agent_turns: Number(document.getElementById("new-objective-turns").value),
        max_tool_calls: Number(document.getElementById("new-objective-tools").value),
        max_estimated_cost_usd: Number(document.getElementById("new-objective-cost").value),
        required_outputs: document.getElementById("new-objective-outputs").value,
        allowed_commands: document.getElementById("new-objective-commands").value
      })
    });
    if (!response.ok) throw await startError(response, "save");
    await loadObjectives();
    text("start-status", "saved");
  } catch (error) {
    text("start-status", error.message);
  }
}

function renderApprovals(approvals) {
  currentApprovals = approvals;
  renderList("approvals", approvals, (approval) => `
    <div class="row">
      <b>${escapeHtml(approval.status)}</b>
      <span>
        ${escapeHtml(approval.command_or_tool)} ${escapeHtml(approval.policy_reason)}
        ${approval.status === "pending" ? `
          <span class="approval-actions">
            <button type="button" data-approval="${escapeHtml(approval.approval_id)}" data-decision="approve_once">Approve</button>
            <button type="button" data-approval="${escapeHtml(approval.approval_id)}" data-decision="deny">Deny</button>
          </span>
        ` : ""}
      </span>
    </div>
  `);
}

async function loadApprovals() {
  try {
    const response = await fetch("/api/approvals", { headers: { accept: "application/json" } });
    if (!response.ok) throw new Error(`approvals ${response.status}`);
    const payload = await response.json();
    renderApprovals(payload.approvals ?? []);
  } catch {
    renderApprovals([]);
  }
}

async function respondApproval(approvalId, decision) {
  await fetch("/api/approvals/respond", {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json" },
    body: JSON.stringify({ approval_id: approvalId, decision, reason: "dashboard decision" })
  });
  await loadApprovals();
}

async function loadRuntimeSettings() {
  try {
    const [response, preflightResponse] = await Promise.all([
      fetch("/api/runtime", { headers: { accept: "application/json" } }),
      fetch("/api/preflight", { headers: { accept: "application/json" } })
    ]);
    if (!response.ok) throw new Error(`runtime ${response.status}`);
    const payload = await response.json();
    const preflightPayload = preflightResponse.ok ? await preflightResponse.json() : {};
    const runtime = payload.runtime ?? {};
    const preflight = preflightPayload.preflight ?? {};
    const rows = [
      { label: "primary", value: "external_codex_cli" },
      { label: "upstream", value: runtime.upstream_codex_commit },
      { label: "patchset", value: runtime.arl_patchset },
      { label: "exec", value: runtime.binaries?.arl_codex_exec?.present ? "present" : "missing" },
      { label: "daemon", value: runtime.binaries?.arl_codexd?.present ? "present" : "missing" },
      { label: "live smoke", value: preflight.openrouter_live_smoke?.status ?? "unknown" },
      { label: "smoke helper", value: preflight.openrouter_live_smoke?.helper_command ?? "unavailable" }
    ];
    renderList("runtime-settings", rows, (row) => `<div class="row"><b>${escapeHtml(row.label)}</b><span>${escapeHtml(row.value)}</span></div>`);
  } catch {
    renderList("runtime-settings", [], () => "");
  }
}

async function loadDomainPacks() {
  try {
    const response = await fetch("/api/domain-packs", { headers: { accept: "application/json" } });
    if (!response.ok) throw new Error(`domain-packs ${response.status}`);
    const payload = await response.json();
    renderList("domain-packs", payload.domain_packs ?? [], (pack) => `<div class="row"><b>${escapeHtml(pack.domain)}</b><span>${escapeHtml(pack.valid ? "valid" : "invalid")} ${escapeHtml(pack.capabilities?.length ?? 0)} capabilities</span></div>`);
  } catch {
    renderList("domain-packs", [], () => "");
  }
}

async function loadToolForge() {
  try {
    const response = await fetch("/api/tool-forge", { headers: { accept: "application/json" } });
    if (!response.ok) throw new Error(`tool-forge ${response.status}`);
    const payload = await response.json();
    renderList("tool-forge", payload.tools ?? [], (tool) => `<div class="row"><b>${escapeHtml(tool.status)}</b><span>${escapeHtml(tool.name ?? tool.tool_id)} ${escapeHtml(tool.tests)} tests</span></div>`);
  } catch {
    renderList("tool-forge", [], () => "");
  }
}

async function loadPromptRegistry() {
  try {
    const response = await fetch("/api/prompt-registry", { headers: { accept: "application/json" } });
    if (!response.ok) throw new Error(`prompt-registry ${response.status}`);
    const payload = await response.json();
    renderList("prompt-registry", payload.prompts ?? [], (prompt) => `<div class="row"><b>${escapeHtml(prompt.role)}</b><span>${escapeHtml(prompt.prompt_id)} ${escapeHtml(prompt.version)}</span></div>`);
  } catch {
    renderList("prompt-registry", [], () => "");
  }
}

async function loadArtifacts(runId) {
  if (!runId || runId === "no-run") {
    renderList("artifacts", [], () => "");
    return;
  }
  try {
    const response = await fetch(`/api/runs/${encodeURIComponent(runId)}/artifacts`, { headers: { accept: "application/json" } });
    if (!response.ok) throw new Error(`artifacts ${response.status}`);
    const payload = await response.json();
    renderList("artifacts", payload.artifacts ?? [], (item) => `
      <button class="artifact-item" type="button" data-artifact="${escapeHtml(item.path)}">
        <span>artifact</span>
        <b>${escapeHtml(item.path)}</b>
      </button>
    `);
  } catch {
    renderList("artifacts", [], () => "");
  }
}

async function loadArtifactContent(runId, artifactPath) {
  const preview = document.getElementById("artifact-preview");
  preview.textContent = "loading";
  const lowerPath = artifactPath.toLowerCase();
  const rawUrl = `/api/runs/${encodeURIComponent(runId)}/artifact-raw?path=${encodeURIComponent(artifactPath)}`;
  if (lowerPath.endsWith(".svg") || lowerPath.endsWith(".png") || lowerPath.endsWith(".jpg") || lowerPath.endsWith(".jpeg") || lowerPath.endsWith(".gif")) {
    preview.innerHTML = `<img class="artifact-media" src="${escapeHtml(rawUrl)}" alt="${escapeHtml(artifactPath)}">`;
    return;
  }
  if (lowerPath.endsWith(".html")) {
    preview.innerHTML = `<iframe class="artifact-frame" src="${escapeHtml(rawUrl)}" title="${escapeHtml(artifactPath)}"></iframe>`;
    return;
  }
  try {
    const response = await fetch(`/api/runs/${encodeURIComponent(runId)}/artifact?path=${encodeURIComponent(artifactPath)}`, {
      headers: { accept: "application/json" }
    });
    if (!response.ok) throw new Error(`artifact ${response.status}`);
    const payload = await response.json();
    preview.textContent = `${payload.artifact.path}\n\n${payload.artifact.content}`;
  } catch {
    preview.textContent = "failed";
  }
}

async function runAgentPrompt() {
  if (runStartBusy) return;
  const prompt = document.getElementById("agent-prompt").value.trim();
  if (!prompt) return;
  consoleEvents = [];
  addConsoleEvent({
    event_id: `event_ui_start_${Date.now()}`,
    type: "dashboard.action",
    producer: "dashboard",
    timestamp: new Date().toISOString(),
    payload: { action: "run_clicked" }
  });
  text("start-status", "starting");
  setRunBusy(true);
  try {
    const response = await fetch("/api/agent-runs/start", {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify({ prompt })
    });
    if (!response.ok) throw await startError(response, "agent");
    const payload = await response.json();
    currentRunId = payload.run?.run_id;
    setRunBusy(true);
    text("start-status", `running ${currentRunId}`);
    await loadArtifacts(currentRunId);
    const streaming = startEventStream(currentRunId, async (streamStatus) => {
      text("start-status", streamStatus);
      setRunBusy(false);
      await loadDashboard();
      await loadArtifacts(currentRunId);
    });
    if (!streaming) {
      text("start-status", "stream unavailable");
      setRunBusy(false);
    }
  } catch (error) {
    text("start-status", error.message);
    setRunBusy(false);
  }
}

async function stopRun() {
  if (!currentRunId) return;
  text("start-status", "stopping");
  try {
    const response = await fetch(`/api/runs/${encodeURIComponent(currentRunId)}/stop`, {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify({ reason: "dashboard stop button" })
    });
    if (!response.ok) throw await startError(response, "stop");
    const payload = await response.json();
    text("start-status", payload.run?.status ?? "stopping");
  } catch (error) {
    text("start-status", error.message);
    setRunBusy(false);
  }
}

async function loadDashboard() {
  try {
    const response = await fetch("/api/runs", { headers: { accept: "application/json" } });
    if (!response.ok) throw new Error(`dashboard API ${response.status}`);
    const payload = await response.json();
    render(payload.selected ? payload : samplePayload);
  } catch {
    render(samplePayload);
  }
}

function toggleDeveloper(open) {
  const drawer = document.getElementById("developer-drawer");
  drawer.classList.toggle("open", open);
  drawer.setAttribute("aria-hidden", open ? "false" : "true");
}

document.getElementById("run-agent-prompt").addEventListener("click", runAgentPrompt);
document.getElementById("save-objective").addEventListener("click", saveObjective);
document.getElementById("stop-run").addEventListener("click", stopRun);
document.getElementById("toggle-developer").addEventListener("click", () => toggleDeveloper(true));
document.getElementById("close-developer").addEventListener("click", () => toggleDeveloper(false));
document.getElementById("refresh-artifacts").addEventListener("click", () => loadArtifacts(currentRunId));
document.getElementById("approvals").addEventListener("click", (event) => {
  const button = event.target.closest("button[data-approval]");
  if (!button) return;
  respondApproval(button.dataset.approval, button.dataset.decision);
});
document.getElementById("artifacts").addEventListener("click", (event) => {
  const button = event.target.closest("button[data-artifact]");
  if (!button || !currentRunId) return;
  loadArtifactContent(currentRunId, button.dataset.artifact);
});
for (const button of document.querySelectorAll(".console-tab")) {
  button.addEventListener("click", () => {
    currentConsoleFilter = button.dataset.consoleFilter;
    for (const tab of document.querySelectorAll(".console-tab")) {
      const active = tab === button;
      tab.classList.toggle("active", active);
      tab.setAttribute("aria-selected", active ? "true" : "false");
    }
    renderConsole();
  });
}

loadObjectives();
loadApprovals();
loadRuntimeSettings();
loadDomainPacks();
loadToolForge();
loadPromptRegistry();
loadDashboard();
