# ARL Patchset Plan

Pinned upstream source is copied into this directory. The current build slice adds a separate Rust shim under `shim/` rather than mutating upstream Codex internals directly.

`ARL_PATCHSET.json` is the machine-readable patch inventory used by `arl codex patch-status`. It maps the eight explicit instruction patch points to implementation files, tests, and known gaps.

Planned patchset v0:

- rename binaries to `arl-codexd` and `arl-codex-exec`
- add ARL runtime metadata
- propagate `ARL_RUN_ID`
- add `--arl-run-root`
- emit ARL event envelopes
- isolate `ARL_CODEX_HOME`
- block `danger-full-access` by default
- add `arl.runtime.info`
- add `arl.run.attach`
- add app-server shim methods for run status, policy get/set, evidence listing, approval response, role-thread creation, and cancellation

Implemented in shim:

- `arl-codex-exec --arl-runtime-info`
- `arl-codexd --arl-runtime-info`
- dangerous flag rejection for `danger-full-access`, `--yolo`, and `--dangerously-bypass-approvals-and-sandbox`
- `--arl-run-root` event file emission
- stdio JSON-RPC responses for `initialize`, `arl.runtime.info`, `arl.run.attach`, `arl.run.status`, `arl.policy.get`, `arl.policy.set`, `arl.evidence.list`, `arl.approval.respond`, `arl.thread.create_for_role`, and `arl.run.cancel`
- app-server-style notifications for `thread/started`, `turn/started`, `item/completed`, `turn/completed`, `approval/decided`, and `run/cancelled`

Implemented in copied upstream Cargo manifests:

- `codex-rs/exec/Cargo.toml` adds `arl-codex-exec` as a binary alias for the current exec entry point
- `codex-rs/app-server/Cargo.toml` adds `arl-codexd` as a binary alias for the current app-server entry point
- `codex-rs/cli/Cargo.toml` adds `arl-codex` as a binary alias for the current CLI entry point

Implemented inside copied upstream binary entry points:

- `codex-rs/exec/src/main.rs` exposes `--arl-runtime-info`, blocks dangerous modes through `codex_core::arl`, and maps `ARL_CODEX_HOME` to upstream `CODEX_HOME` before normal startup
- `codex-rs/exec/src/main_tests.rs` verifies the native `arl-codex-exec` startup hook
- `codex-rs/app-server/src/main.rs` exposes `--arl-runtime-info`, blocks dangerous modes through `codex_core::arl`, and maps `ARL_CODEX_HOME` to upstream `CODEX_HOME` for `arl-codexd`

Implemented inside copied upstream `codex-core`:

- `codex-rs/core/src/arl.rs` defines ARL runtime metadata, run-context/event-envelope types, `ARL_CODEX_HOME` isolation helpers, evidence-candidate event hooks, and dangerous runtime argument validation
- `codex-rs/protocol/src/protocol.rs` adds an `ArlEvidenceCandidate` protocol event payload
- `codex-rs/core/src/session/mod.rs` emits ARL evidence-candidate protocol events from the central native `send_event` path for completed patch file changes, command outputs/test results, MCP tool results, and final turn messages
- `codex-rs/rollout/src/policy.rs` excludes ARL evidence-candidate protocol events from replayable rollout persistence, while `codex-rs/rollout-trace/src/protocol_event.rs` classifies them for trace output
- `codex-rs/mcp-server/src/codex_tool_runner.rs` accepts ARL evidence-candidate notifications on the MCP tool-runner event path without treating them as actionable tool output
- `codex-rs/core/src/arl_tests.rs` and `codex-rs/core/src/session/tests.rs` compile and test that native copied crate surface
- `scripts/run-all-tests.mjs` runs `cargo test -p codex-core arl_ --lib`

Implemented in ARL event mappers:

- `packages/core/src/evidence/index.mjs` classifies file changes, command output, test results, agent final messages, and MCP tool results as evidence candidates
- `packages/core/src/codex-event-mapper.mjs` attaches candidates to mapped Codex JSONL events
- `packages/appserver-client/src/event-mapper.mjs` attaches candidates to mapped app-server events
- `packages/core/src/run-ledger/finalize.mjs` promotes candidates only when the referenced artifact exists inside the run folder and can be hashed

Implemented inside copied upstream `codex-app-server`:

- `codex-rs/app-server/src/arl_protocol.rs` defines the ARL app-server method registry, initialize capability payload, and pure ARL request handler
- `codex-rs/app-server/src/arl_protocol_tests.rs` compiles and tests the native app-server method registry and handler contract
- `codex-rs/app-server/src/message_processor.rs` routes ARL JSON-RPC extension methods through the native app-server request dispatcher
- `codex-rs/app-server/src/message_processor_tracing_tests.rs` verifies `arl.runtime.info` and `arl.run.attach` through `MessageProcessor`
- `scripts/run-all-tests.mjs` runs `cargo test -p codex-app-server arl_ --lib`

Not yet patched into upstream Codex source:

- native hash promotion at source-event time; ARL promotion is currently run-folder/hash-gated during finalization
