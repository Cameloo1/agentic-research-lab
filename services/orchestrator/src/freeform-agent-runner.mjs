import path from "node:path";
import { createHash } from "node:crypto";
import { ExternalCodexExecAdapter, loadObjective, validateObjective, writeJson } from "../../../packages/core/src/index.mjs";
import { ensureDir } from "../../../packages/core/src/fs-utils.mjs";

function slugify(value, fallback = "objective") {
  const slug = String(value ?? "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 52);
  return slug || fallback;
}

function shortHash(value) {
  return createHash("sha256").update(String(value)).digest("hex").slice(0, 8);
}

function inferDomain(prompt) {
  const text = String(prompt ?? "").toLowerCase();
  if (/\b(cve|xss|csrf|sqli|security|vulnerability|threat)\b/.test(text)) return "security";
  if (/\b(robot|sim|simulation|isaac|openusd|omniverse|unity)\b/.test(text)) return "simulation";
  if (/\b(rl|reinforcement|policy|reward|gym)\b/.test(text)) return "rl";
  if (/\b(market|price|btc|bitcoin|stock|backtest|trading|portfolio)\b/.test(text)) return "quant";
  if (/\b(ml|model|train|dataset|regression|classification|hmm|cluster)\b/.test(text)) return "ml";
  if (/\b(revenue|customer|market research|business)\b/.test(text)) return "business";
  return "code";
}

function wantsNetwork(prompt) {
  return /\b(fetch|pull|download|current|latest|up to date|up-to-date|api|web|price|data)\b/i.test(String(prompt ?? ""));
}

export function createObjectiveFromFreeformPrompt(prompt, { now = new Date() } = {}) {
  const trimmed = String(prompt ?? "").trim();
  if (!trimmed) throw new Error("prompt is required");
  const id = `${slugify(trimmed, "agent-objective")}-${shortHash(trimmed)}`;
  const networkMode = wantsNetwork(trimmed) ? "allowlist" : "none";
  return {
    id,
    title: trimmed.length > 80 ? `${trimmed.slice(0, 77)}...` : trimmed,
    goal: trimmed,
    domain: inferDomain(trimmed),
    risk_level: "medium",
    created_at: now.toISOString(),
    version: "0.1.0",
    runtime: {
      mode: "external_codex_cli",
      codex_runtime: "stock",
      sandbox: "workspace-write",
      network: networkMode,
      approval_policy: "never"
    },
    success_metrics: [
      {
        id: "agent-executed-in-run-workspace",
        description: "A Codex worker ran inside the isolated run workspace.",
        measurement: "manifest runtime and event log",
        target: "runtime == external_codex_cli"
      },
      {
        id: "evidence-artifacts-produced",
        description: "The agent produced traceable workspace or artifact files for the objective.",
        measurement: "evidence ledger",
        target: "one or more agent-created artifacts are hashed"
      }
    ],
    budgets: {
      max_minutes: 30,
      max_agent_turns: 8,
      max_tool_calls: 80,
      max_estimated_cost_usd: 5
    },
    permissions: {
      filesystem: {
        read_roots: ["./workspace"],
        write_roots: ["./.arl/runs/{run_id}/workspace", "./.arl/runs/{run_id}/artifacts"],
        forbidden_roots: ["~/.ssh", "~/.aws", "~/.codex"]
      },
      network: {
        mode: networkMode,
        allowlist: networkMode === "allowlist" ? [
          "https://query1.finance.yahoo.com",
          "https://query2.finance.yahoo.com",
          "https://api.coingecko.com",
          "https://stooq.com",
          "https://pypi.org",
          "https://files.pythonhosted.org"
        ] : []
      },
      commands: {
        allow: ["node", "npm", "python", "py", "pip", "powershell"],
        deny: ["brokerage", "order", "danger-full-access", "--yolo", "rm -rf", "format", "del /s /q"]
      },
      secrets: {
        mode: "none",
        allowed_names: []
      },
      mcp: {
        enabled: false,
        allowed_servers: [],
        require_approval: true
      },
      tools: {
        allow: [],
        deny: [],
        require_manifests: true
      }
    },
    required_outputs: [
      "hypotheses.json",
      "experiment_plan.json",
      "claims.json",
      "evidence.json",
      "report.md",
      "artifacts/final-message.md"
    ],
    forbidden_actions: [
      "modify files outside the run workspace or run artifacts directory",
      "place live trades",
      "connect to a brokerage account",
      "claim unsupported benchmark or performance wins"
    ],
    forbidden_claims: [
      "guaranteed profit",
      "risk-free return",
      "state of the art without benchmark evidence",
      "completed successfully without generated artifacts"
    ],
    metadata: {
      source: "freeform_prompt",
      original_prompt: trimmed
    }
  };
}

export function buildFreeformAgentPrompt({ objective, workspace, artifactsDir }) {
  return [
    "You are an Autoresearch Lab worker running inside an isolated repo-style sandbox.",
    "",
    `Workspace directory: ${workspace}`,
    `Artifact output directory: ${artifactsDir}`,
    "",
    "User objective:",
    objective.goal,
    "",
    "Do the actual work end to end inside this sandbox.",
    "Create scripts, notebooks, data files, reports, and visual outputs as needed.",
    "Run the code or commands needed to verify the result.",
    "Save durable deliverables in the artifact output directory. For visual work, save a chart or HTML/SVG/image artifact there.",
    "Keep intermediate source code in the workspace directory.",
    "Do not modify files outside the workspace or artifact output directory.",
    "Do not claim success unless the relevant artifacts exist and you inspected the command results.",
    "In your final message, list the exact artifact filenames you produced and any limitations or unknowns."
  ].join("\n");
}

export async function createFreeformObjectiveFile(prompt, repoRoot = process.cwd(), options = {}) {
  const objective = createObjectiveFromFreeformPrompt(prompt, options);
  const root = path.join(repoRoot, ".arl", "objectives");
  const objectivePath = path.join(root, `${objective.id}.json`);
  await ensureDir(root);
  await writeJson(objectivePath, objective);
  const validation = await validateObjective(objective, repoRoot);
  if (!validation.valid) throw new Error(validation.errors.join("\n"));
  return {
    objective,
    path: objectivePath,
    relativePath: path.relative(repoRoot, objectivePath).replaceAll("\\", "/")
  };
}

export async function runFreeformAgentPrompt(
  prompt,
  repoRoot = process.cwd(),
  { runId = null, adapter = new ExternalCodexExecAdapter(), now = new Date(), timeoutMs = 600000 } = {}
) {
  const created = await createFreeformObjectiveFile(prompt, repoRoot, { now });
  const loaded = await loadObjective(created.path);
  const preparedRunId = runId ?? undefined;
  const runRoot = preparedRunId ? path.join(repoRoot, ".arl", "runs", preparedRunId) : null;
  const workspace = runRoot ? path.join(runRoot, "workspace") : null;
  const artifactsDir = workspace ? path.join(workspace, "artifacts") : null;
  const result = await adapter.run({
    objective: loaded.data,
    objectiveRaw: loaded.raw,
    repoRoot,
    ...(preparedRunId ? { runId: preparedRunId } : {}),
    promptFactory: ({ workspace: actualWorkspace, artifactsDir: actualArtifactsDir }) => buildFreeformAgentPrompt({
      objective: loaded.data,
      workspace: workspace ?? actualWorkspace,
      artifactsDir: artifactsDir ?? actualArtifactsDir
    }),
    timeoutMs
  });
  return {
    ...result,
    objective: created.objective,
    objectivePath: created.relativePath
  };
}

export async function startFreeformAgentPrompt(
  prompt,
  repoRoot = process.cwd(),
  {
    runId = null,
    adapter = new ExternalCodexExecAdapter(),
    now = new Date(),
    timeoutMs = 600000,
    onEvent = null
  } = {}
) {
  const created = await createFreeformObjectiveFile(prompt, repoRoot, { now });
  const loaded = await loadObjective(created.path);
  const preparedRunId = runId ?? undefined;
  const runRoot = preparedRunId ? path.join(repoRoot, ".arl", "runs", preparedRunId) : null;
  const workspace = runRoot ? path.join(runRoot, "workspace") : null;
  const artifactsDir = workspace ? path.join(workspace, "artifacts") : null;
  const started = await adapter.start({
    objective: loaded.data,
    objectiveRaw: loaded.raw,
    repoRoot,
    ...(preparedRunId ? { runId: preparedRunId } : {}),
    promptFactory: ({ workspace: actualWorkspace, artifactsDir: actualArtifactsDir }) => buildFreeformAgentPrompt({
      objective: loaded.data,
      workspace: workspace ?? actualWorkspace,
      artifactsDir: artifactsDir ?? actualArtifactsDir
    }),
    timeoutMs,
    onEvent
  });
  return {
    ...started,
    objective: created.objective,
    objectivePath: created.relativePath
  };
}
