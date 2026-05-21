export class RuntimeAdapter {
  constructor(kind) {
    this.kind = kind;
  }

  async run() {
    throw new Error("RuntimeAdapter.run must be implemented by subclasses");
  }
}

export const RUNTIME_KINDS = {
  dryRun: "dry_run",
  externalCodexCli: "external_codex_cli",
  openrouterModel: "openrouter_model",
  bundledUpstreamCodex: "bundled_upstream_codex",
  forkedCodexExec: "forked_codex_exec",
  forkedCodexAppServer: "forked_codex_app_server"
};
