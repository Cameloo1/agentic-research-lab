# Codex CLI Full Repo Analysis

Upstream commit:

```text
163eac9306e86b38c5ab3986eefd5fd3be616b06
```

## Repo Shape

The upstream repo is a Rust workspace under `codex-rs/` with many crates, plus TypeScript/Python SDKs and packaging material. Key crates for Autoresearch are:

- `cli`: command routing and user-facing Codex entry point
- `exec`: headless non-interactive execution
- `app-server`: long-running app-server runtime
- `app-server-protocol`: JSON-RPC/event protocol types and TypeScript schema fixtures
- `core`: agent turn/runtime core
- `protocol`: lower-level protocol model
- `sandboxing`, `windows-sandbox-rs`, `linux-sandbox`: sandbox surfaces
- `execpolicy` and `execpolicy-legacy`: command policy surfaces
- `mcp-server` and `codex-mcp`: MCP server/client surfaces
- `tui`: interactive terminal UI

## Stable Bootstrap Surface

`codex exec` is the right bridge for early Autoresearch runs because it is a non-interactive execution mode and can be wrapped by a child process adapter.

## Final Runtime Surface

`app-server` and `app-server-protocol` are the long-term dashboard integration surfaces because they expose thread, turn, item, approval, and streamed event concepts.

## Windows-Relevant Surfaces

`windows-sandbox-rs` is important for Autoresearch because Windows is the first supported local platform. Autoresearch should not bypass Codex's Windows sandbox direction; it should add a higher-level policy compiler and path guard above it.

