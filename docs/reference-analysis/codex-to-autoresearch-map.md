# Codex to Autoresearch Map

| Codex Surface | Autoresearch Use |
| --- | --- |
| `codex exec` | Bootstrap `ExternalCodexExecAdapter` |
| JSONL execution events | `CodexEventMapper` -> ARL event ledger |
| `app-server` | Final `arl-codexd` runtime |
| `app-server-protocol` | Dashboard streaming and approvals |
| `execpolicy` | Input to ARL permission compiler |
| `sandboxing` | Runtime sandbox selection |
| `windows-sandbox-rs` | Windows-first sandbox support |
| `mcp-server` / `codex-mcp` | Disabled by default until Tool Forge policy is mature |
| `tui` | Later optional TUI inspiration, not v1 |
| `config` / auth persistence | Runtime home isolation and generated config |

## Patch Priority

1. ARL runtime identity
2. ARL run ID propagation
3. ARL event envelope
4. Evidence artifact hook
5. Policy guard
6. Dangerous mode blocking
7. App-server ARL methods
8. Output schema enforcement

