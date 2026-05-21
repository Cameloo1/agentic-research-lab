# Codex Risk Notes

## Do Not Patch Yet

- app-server protocol internals before the ARL event model is stable
- sandbox internals before ARL policy manifests are validated
- MCP enablement before Tool Forge permission promotion exists
- auth/session persistence before `ARL_CODEX_HOME` isolation is implemented

## Drift Risks

- JSONL event fields can change between Codex versions.
- App-server protocol versions can change.
- Sandbox behavior differs by platform.
- Global user Codex config can leak into wrapper mode unless isolated.

## Mitigations

- Pin upstream SHA.
- Preserve raw Codex events.
- Map Codex events to separate ARL events.
- Keep adapters behind interfaces.
- Keep ExternalCodexExecAdapter as fallback compatibility mode.
- Require protocol compatibility tests before adopting a new upstream runtime.

