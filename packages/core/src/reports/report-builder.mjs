export function buildReport({ objective, manifest, hypotheses, experimentPlan, claims, evidence, evidenceHealth, verifierReport }) {
  const unknowns = claims.filter((claim) => claim.status === "unknown" || claim.status === "not_tested");
  const agentSummary = manifest.summary?.multi_agent
    ? "Multi-agent shim roles produced typed artifacts through separate app-server shim threads. No model-backed Codex agents executed."
    : manifest.summary?.arl_codexd_runtime
      ? "arl-codexd runtime alias streamed local app-server thread and turn events into the run ledger. No model-backed Codex turn executed."
      : manifest.summary?.app_server_streaming
      ? "App-server shim runtime streamed local thread and turn events into the run ledger. No model-backed Codex turn executed."
      : manifest.summary?.bundled_runtime_smoke
        ? "Bundled pinned ARL Codex exec runtime was smoke-tested for local metadata and binary presence. No model-backed Codex turn executed."
      : manifest.summary?.model_execution
        ? `Model-backed runtime executed through ${manifest.runtime.openrouter_model ?? manifest.runtime.kind}. Generated content remains independently verifiable only through the evidence ledger.`
        : "Dry-run Principal Investigator, Planner, Evidence Librarian, and Verifier placeholders were used. No Codex execution happened.";
  const runtimeCommand = manifest.runtime.kind === "bundled_upstream_codex"
    ? "run --runtime bundled-codex"
    : manifest.runtime.kind === "arl_codexd"
      ? "run --runtime arl-codexd"
      : manifest.runtime.kind === "app_server_shim"
        ? "run --runtime app-server-shim"
        : manifest.runtime.kind === "multi_agent_app_server_shim"
          ? "run --runtime multi-agent-shim"
          : "run --dry-run";
  const limitations = [
    manifest.summary?.model_execution ? "- Model output correctness is not assumed without independent evidence." : "- Dry-run/static verification validates Autoresearch artifacts only.",
    manifest.summary?.codex_execution ? "- Codex runtime execution occurred; inspect event logs before trusting generated claims." : "- No Codex runtime or shell command execution occurred."
  ];
  const lines = [
    `# Autoresearch Report: ${objective.title}`,
    "",
    "## Objective",
    objective.goal,
    "",
    "## Runtime",
    `Mode: ${manifest.runtime.kind}`,
    `Sandbox: ${objective.runtime.sandbox}`,
    `Network: ${objective.runtime.network}`,
    "",
    "## Agents",
    agentSummary,
    "",
    "## Hypotheses",
    ...hypotheses.map((item) => `- ${item.hypothesis_id}: ${item.text} (${item.status})`),
    "",
    "## Experiments",
    ...experimentPlan.steps.map((step, index) => `${index + 1}. ${step}`),
    "",
    "## Artifacts",
    "- artifacts/hypotheses.json",
    "- artifacts/experiment_plan.json",
    "- artifacts/final-message.md",
    "",
    "## Claims",
    ...claims.map((claim) => `- ${claim.status}: ${claim.text} [${claim.evidence_ids.join(", ") || "no evidence"}]`),
    "",
    "## Evidence",
    ...evidence.map((item) => `- ${item.evidence_id}: ${item.summary} (${item.strength})`),
    "",
    "## Verification",
    `Verifier status: ${verifierReport.status}`,
    `Evidence health: ${evidenceHealth.label}`,
    "",
    "## Failures",
    evidenceHealth.issues.length === 0 ? "None detected in dry-run static verification." : JSON.stringify(evidenceHealth.issues, null, 2),
    "",
    "## Unknowns",
    unknowns.length === 0 ? "None." : unknowns.map((claim) => `- ${claim.text}`).join("\n"),
    "",
    "## Limitations",
    ...limitations,
    "",
    "## Reproduction Steps",
    `node ./packages/cli/src/arl.mjs ${runtimeCommand} examples/objectives/${objective.id}.yaml`,
    "",
    "## Next Runs",
    "- Run through ExternalCodexExecAdapter after bootstrap validation.",
    ""
  ];
  return lines.join("\n");
}
