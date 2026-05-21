import path from "node:path";

const FORBIDDEN_RUNTIME_MODES = new Set(["danger-full-access"]);
const FORBIDDEN_COMMAND_SNIPPETS = [
  "rm -rf",
  "del /s /q",
  "format",
  "Invoke-WebRequest"
];

export function isPathInside(root, candidate) {
  const resolvedRoot = path.resolve(root);
  const resolvedCandidate = path.resolve(root, candidate);
  const rootCmp = process.platform === "win32" ? resolvedRoot.toLowerCase() : resolvedRoot;
  const candidateCmp = process.platform === "win32" ? resolvedCandidate.toLowerCase() : resolvedCandidate;
  return candidateCmp === rootCmp || candidateCmp.startsWith(`${rootCmp}${path.sep}`);
}

export function validateCommandPolicy(command, permissionManifest) {
  const deny = permissionManifest?.commands?.deny ?? [];
  const allow = permissionManifest?.commands?.allow ?? [];
  const deniedByManifest = deny.some((snippet) => command.includes(snippet));
  const deniedByBuiltin = FORBIDDEN_COMMAND_SNIPPETS.some((snippet) => command.includes(snippet));
  const executable = command.trim().split(/\s+/)[0];
  const allowed = allow.length === 0 || allow.includes(executable);
  return {
    allowed: allowed && !deniedByManifest && !deniedByBuiltin,
    reason: !allowed
      ? `command executable ${executable} is not allowlisted`
      : deniedByManifest || deniedByBuiltin
        ? "command contains a denied snippet"
        : "allowed"
  };
}

export function validateNetworkPolicy(targetUrl, permissionManifest) {
  const network = permissionManifest?.network ?? { mode: "none", allowlist: [] };
  if (network.mode === "none") {
    return { allowed: false, reason: "network is disabled" };
  }
  let parsed;
  try {
    parsed = new URL(targetUrl);
  } catch {
    return { allowed: false, reason: "invalid URL" };
  }
  const allowed = (network.allowlist ?? []).some((entry) => {
    const normalized = entry.includes("://") ? entry : `https://${entry}`;
    try {
      const allowedUrl = new URL(normalized);
      return parsed.protocol === allowedUrl.protocol && parsed.hostname === allowedUrl.hostname;
    } catch {
      return parsed.hostname === entry;
    }
  });
  return {
    allowed,
    reason: allowed ? "allowed" : `host ${parsed.hostname} is not allowlisted`
  };
}

export function validateMcpPolicy(request = {}, permissionManifest) {
  const mcp = permissionManifest?.mcp ?? {
    enabled: false,
    allowed_servers: [],
    require_approval: true
  };
  const server = request.server ?? request.server_name ?? "";
  if (!mcp.enabled) {
    return { allowed: false, reason: "MCP is disabled" };
  }
  if (!(mcp.allowed_servers ?? []).includes(server)) {
    return { allowed: false, reason: `MCP server ${server || "unknown"} is not allowlisted` };
  }
  if (mcp.require_approval && request.approved !== true) {
    return { allowed: false, reason: "MCP enablement requires approval" };
  }
  return { allowed: true, reason: "allowed" };
}

export function validateToolPolicy(request = {}, permissionManifest) {
  const tools = permissionManifest?.tools ?? {
    allow: [],
    deny: [],
    require_manifests: true
  };
  const toolId = request.tool_id ?? request.name ?? "";
  if ((tools.deny ?? []).includes(toolId)) {
    return { allowed: false, reason: `tool ${toolId || "unknown"} is denied` };
  }
  if ((tools.allow ?? []).length === 0 || !(tools.allow ?? []).includes(toolId)) {
    return { allowed: false, reason: `tool ${toolId || "unknown"} is not allowlisted` };
  }
  if (tools.require_manifests !== false && request.permission_manifest_present !== true) {
    return { allowed: false, reason: "tool permission manifest is required" };
  }
  return { allowed: true, reason: "allowed" };
}

export function validateApprovalDecision(decision, allowedResponses = ["approve_once", "approve_for_run", "deny"]) {
  const allowed = allowedResponses.includes(decision);
  return {
    allowed,
    reason: allowed ? "allowed" : `approval decision ${decision} is not allowed`
  };
}

export function validateObjectivePolicy(objective) {
  const errors = [];
  if (FORBIDDEN_RUNTIME_MODES.has(objective?.runtime?.sandbox)) {
    errors.push("$.runtime.sandbox danger-full-access is forbidden");
  }
  if (objective?.runtime?.network !== "none" && objective?.permissions?.network?.mode === "none") {
    errors.push("$.runtime.network conflicts with permissions.network.mode");
  }
  if (objective?.permissions?.mcp?.enabled === true) {
    const allowedServers = objective.permissions.mcp.allowed_servers ?? [];
    if (allowedServers.length === 0) {
      errors.push("$.permissions.mcp.allowed_servers must list at least one server when MCP is enabled");
    }
    if (objective.permissions.mcp.require_approval !== true) {
      errors.push("$.permissions.mcp.require_approval must be true when MCP is enabled");
    }
  }
  if (objective?.permissions?.tools?.require_manifests === false) {
    errors.push("$.permissions.tools.require_manifests must stay true");
  }
  for (const action of objective?.forbidden_actions ?? []) {
    if (/live trade|place live trades|brokerage/i.test(action) && objective.domain === "quant") {
      continue;
    }
  }
  for (const denied of objective?.permissions?.commands?.deny ?? []) {
    if (/danger-full-access|--yolo/i.test(denied)) {
      continue;
    }
  }
  return { valid: errors.length === 0, errors };
}

export function redactSecrets(text, secretNames = []) {
  let redacted = text;
  for (const name of secretNames) {
    const value = process.env[name];
    if (value) redacted = redacted.split(value).join("[REDACTED]");
  }
  return redacted;
}
