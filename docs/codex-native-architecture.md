# Codex-Native Architecture

Autoresearch should not permanently call a global `codex` binary. The final product owns:

- `arl`: Autoresearch CLI and control plane
- `arl-codex-exec`: headless one-shot runner
- `arl-codexd`: long-running app-server runtime

The stock Codex CLI is useful during bootstrap because `codex exec` exposes a non-interactive automation surface and JSONL event stream. The final architecture pins, audits, and narrowly patches a downstream Codex-derived runtime so Autoresearch controls event envelopes, policy hooks, evidence hooks, runtime homes, and dashboard protocol extensions.

