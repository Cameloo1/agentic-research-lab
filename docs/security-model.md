# Security Model

Autoresearch adds a policy layer above Codex runtime policy.

## Default Deny

- deny writes outside the run workspace
- deny `danger-full-access`
- deny live trading
- deny unauthorized security targets
- deny MCP until Tool Forge permissions mature
- deny tools without explicit permission manifests
- deny secrets unless explicitly allowlisted

## Approval Gates

Approval queue entries include requested action, requesting agent, command/tool, risk level, policy reason, approve once, approve for this run, and deny.

Core policy helpers enforce explicit network allowlists, MCP/tool gates, and approval decisions:

- `validateNetworkPolicy`: blocks all network access in `mode: none`; in `allowlist` mode, host/protocol must match an allowlist entry.
- `validateMcpPolicy`: blocks MCP unless it is enabled, server allowlisted, and approved.
- `validateToolPolicy`: blocks tools unless allowlisted and backed by a permission manifest.
- `validateApprovalDecision`: accepts only `approve_once`, `approve_for_run`, or `deny` by default.

## Path Boundary

All generated runs use a workspace root. Pathguard checks must reject path traversal and resolved paths outside the allowed root.
