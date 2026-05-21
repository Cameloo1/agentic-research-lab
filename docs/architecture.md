# Architecture

```text
Autoresearch Dashboard
  -> TypeScript app layer
  -> Research core
  -> Runtime adapter layer
  -> Codex-derived runtime
  -> Filesystem artifact store, JSONL ledger, SQLite-ready graph metadata
```

## Layers

1. Codex-derived runtime: initially external `codex exec`, later bundled and forked `arl-codexd`.
2. Autoresearch runtime environment: isolated homes, run IDs, policies, generated config, disabled MCP by default.
3. Research orchestration: objectives, hypotheses, experiment plans, typed agent artifacts.
4. Evidence and verification: claim/evidence registry, hash checks, independent verifier.
5. Dashboard: mission control for runs, claims, evidence, approvals, prompts, and domain packs.
6. Domain packs: code, ML, quant-readonly, security-lab, business, RL, simulation.

## Runtime Modes

- `dry_run`: no Codex or shell execution.
- `app_server_shim`: local `arl-codexd` JSON-RPC shim; creates a role thread, streams fixture turn notifications, persists raw/mapped event logs, and adds evidence-backed claims without model execution.
- `multi_agent_shim`: deterministic app-server fixture where every configured role owns a separate thread and typed artifact; validates budget and handoff cycles without model execution.
- `openrouter_model`: OpenRouter chat-completions runtime for model-backed smoke runs; writes request/response logs, final message, evidence, claims, verifier output, and hashes.
- `openrouter_single_agent`: OpenRouter-backed single-agent research loop; writes a traceable agent artifact, evidence hash, supported orchestration claim, verifier output, and hashes.
- `external_codex_cli`: stock Codex bridge for bootstrap.
- `bundled_upstream_codex`: pinned upstream binary.
- `forked_codex_exec`: one-shot ARL fork runner.
- `forked_codex_app_server`: final app-server style runtime.
