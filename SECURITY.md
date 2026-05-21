# Security Policy

Autoresearch Lab is local-first and default-deny. The dry-run runtime performs no shell execution and no Codex execution.

Security-sensitive defaults:

- `danger-full-access` is forbidden by Autoresearch policy.
- Network access defaults to `none`.
- MCP is disabled unless a later Tool Forge permission model explicitly enables it.
- Quant domain packs are research/backtesting only and must not place live trades.
- Security domain packs are defensive/lab only and must not target unauthorized systems.
- Secrets must be redacted from reports, logs, and evidence artifacts.

Report security issues with a minimal reproduction, affected file, expected policy boundary, and observed bypass.

