# Completion Audit

Objective:

```text
Build the fully specced Autoresearch Lab in instructions.txt phase by phase, then fully test it.
```

Audit date: 2026-05-08

See `docs/prompt-to-artifact-checklist.md` for the phase-by-phase prompt-to-artifact mapping.

## Success Criteria From instructions.txt

| Requirement | Evidence | Status |
| --- | --- | --- |
| Use workspace-local `.codex-tools/rg.exe` | `.\.codex-tools\rg.exe --version` -> ripgrep 15.1.0 | Passed |
| Clone/analyze full OpenAI Codex repo | `upstream/openai-codex/`, `upstream/openai-codex.rev`, `docs/reference-analysis/*` | Passed |
| Record upstream commit SHA | `163eac9306e86b38c5ab3986eefd5fd3be616b06` in docs and runtime metadata | Passed |
| Product contract and architecture docs | `docs/product-contract.md`, `docs/architecture.md`, `docs/codex-native-architecture.md` | Passed |
| Non-goals reject unsafe automation/live trading | `docs/non-goals.md`, `SECURITY.md`, quant/security domain packs | Passed |
| MCP/tool permission gating | `schemas/permission-manifest.schema.json`, `validateMcpPolicy`, `validateToolPolicy`, objective and domain-pack fixtures | Passed |
| Fork strategy documented | `docs/codex-fork-strategy.md`, `runtime/arl-codex/ARL_PATCHES.md` | Passed |
| Patchset inventory | `runtime/arl-codex/ARL_PATCHSET.json`, `arl codex patch-status`, runtime patch inventory tests | Passed for shim/orchestrator implementation map |
| Runtime environment documented | `docs/runtime-environment.md` | Passed |
| Completion preflight | `arl preflight`, `packages/core/src/preflight/index.mjs`, CLI/core tests, dashboard `/api/preflight` | Passed for blocker reporting, exact live-smoke approval command, and guarded helper command |
| Evidence model documented | `docs/evidence-model.md` | Passed |
| JSON schemas | `schemas/*.schema.json` | Passed |
| Example objectives | `examples/objectives/code-bugfix.yaml`, `examples/objectives/quant-readonly.yaml` | Passed |
| TypeScript core | `packages/core/src/*` | Passed |
| CLI dry-run | `packages/cli/src/arl.mjs`; `arl run --dry-run` verified | Passed |
| Run cancellation | `arl runs cancel <run_id>`, cancellation manifest/event test | Passed for local ledgers |
| Dry-run creates complete run folder | `.arl/runs/20260507T185237Z-code-bugfix/*` and tests | Passed |
| Evidence/claim summary works | `computeEvidenceHealth`, `arl evidence check`, tests | Passed |
| Dashboard shell and local run API | `packages/ui-autoresearch/*`, `arl dashboard dev`, Phase 9 named views, static accessibility smoke, objective creation/listing, sync start-run API including local and OpenRouter fake-endpoint runtimes, async live start API for local and OpenRouter runtimes, artifact listing/content preview, event SSE replay/tail, agent-thread summaries, approval queue decisions, dashboard server smoke tests | Passed for local create/start/inspect/approve/monitor |
| Python utilities | `python/autoresearch_utils/*`, Python tests | Passed |
| C++ pathguard source/tests | `native/pathguard/*`, static/fixture tests | Passed |
| C++ pathguard compiled binary | `scripts/build-native-pathguard.ps1`, `native/pathguard/build/Release/arl-pathguard.exe`, compiled fixture tests | Passed |
| External Codex adapter | `ExternalCodexExecAdapter`, fake-Codex integration test | Passed |
| Real external Codex smoke | Phase 2 lists the real Codex smoke as optional/manual; automated fake-Codex JSONL coverage exercises the required adapter path | Optional/manual, not a completion blocker |
| OpenRouter model runtime | `OpenRouterRuntimeAdapter`, objective network-permission enforcement for live endpoints, `examples/objectives/code-bugfix-openrouter-smoke.yaml`, fake OpenRouter server tests, CLI `--runtime openrouter` fake endpoint test, evidence/verifier refresh, and live OpenRouter smoke run `20260508T125824861Z-huk1-code-bugfix-openrouter-smoke` | Passed |
| Real OpenRouter model smoke | `node .\packages\cli\src\arl.mjs run --runtime openrouter .\examples\objectives\code-bugfix-openrouter-smoke.yaml --model openai/gpt-5.4-mini` completed as run `20260508T125824861Z-huk1-code-bugfix-openrouter-smoke`; preflight records `openrouter_live_smoke_status=ready` and `openrouter_live_smoke_recorded_model=openai/gpt-5.4-mini-20260317` | Passed |
| Pinned Codex fork source | `runtime/arl-codex/codex-rs`, `codex-cli`, `sdk`, `patches` copied | Passed |
| Built ARL runtime binaries | `runtime/arl-codex/shim/target/debug/arl-codex-exec.exe`, `arl-codexd.exe` | Passed |
| ARL runtime metadata | `ARL_RUNTIME_METADATA.json`, shim `--arl-runtime-info` smoke | Passed |
| Dangerous modes blocked | Rust tests and binary smoke for `danger-full-access` | Passed |
| App-server ARL extension methods | shim JSON-RPC `initialize`, `arl.runtime.info`, `arl.run.attach`, `arl.run.status`, `arl.policy.*`, `arl.evidence.list`, `arl.approval.respond`, `arl.thread.create_for_role`, app-server client tests | Passed for shim |
| Bundled runtime CLI mode | `arl run --runtime bundled-codex`, persisted `logs/bundled-runtime-info.json`, evidence-backed runtime claim | Passed for local metadata smoke |
| Final runtime CLI alias | `arl run --runtime arl-codexd`, manifest kind `arl_codexd`, app-server events, verifier pass | Passed for local shim |
| Runtime install/pin commands | `arl runtime install 0.1.0`, `arl runtime pin 0.1.0`, `.arl/runtime/*.json` tests | Passed |
| Copied upstream `codex-exec` checks | `cargo check -p codex-exec --bin codex-exec` | Passed |
| Copied upstream `codex-app-server` checks | `cargo check -p codex-app-server` | Passed |
| Copied upstream `codex-cli` checks | `cargo check -p codex-cli --bin codex` | Passed |
| Copied upstream ARL binary aliases | `cargo check -p codex-exec --bin arl-codex-exec`, `cargo check -p codex-app-server --bin arl-codexd`, `cargo check -p codex-cli --bin arl-codex`; native `--arl-runtime-info` smokes for `arl-codex-exec` and `arl-codexd` | Passed |
| Native upstream Codex source patched deeply | Upstream source is copied; ARL shim exists; copied `codex-core` has `arl.rs` metadata/policy/event/evidence-candidate/config-home types and tests; copied protocol has `ArlEvidenceCandidate` events; native `Session::send_event` emits candidates for completed patch file changes, command outputs/test results, successful MCP tool results, and final turn messages; rollout trace classifies candidates while rollout persistence excludes them from replayable history; copied MCP server accepts the event type; copied `codex-exec` and `codex-app-server` startup paths call `codex_core::arl`, block dangerous modes, and map `ARL_CODEX_HOME` to upstream `CODEX_HOME`; copied `codex-app-server` has `arl_protocol.rs` method registry/handler and native `MessageProcessor` dispatch tests; JS event mappers expose evidence candidates for file changes, command output, test results, final messages, and MCP tool results; finalization can promote candidates only when artifacts exist inside the run folder and can be hashed; focused upstream suites for `codex-core`, `codex-app-server`, `codex-exec-server`, `codex-mcp-server`, and `codex-tui` pass | Passed for focused native crate scope |
| App-server runtime path | `arl run --runtime app-server-shim`, raw/mapped event logs, evidence-backed claim, verifier pass | Passed for local shim |
| Single-agent research loop | Dry-run and app-server-shim artifacts exist; `openrouter_single_agent` writes a model-backed single-agent artifact, supported claim, evidence hash, verifier pass, CLI path, dashboard start path, and UI runtime option; model-backed OpenRouter live coverage is satisfied by the approved live smoke run | Passed |
| Verifier layer | static verifier, tests, dashboard/report integration | Passed for dry-run |
| Multi-agent lab | `arl run --runtime multi-agent-shim`, eight roles, separate app-server shim threads, typed artifacts, budget/cycle tests, verifier pass | Passed for Phase 8 typed fixture workflow |
| Dashboard v1 complete | local dev server/API, rich objective creation/listing with budget/output/permission controls, all named Phase 9 view surfaces, static accessibility smoke, local run start including bundled/arl-codexd/multi-agent/OpenRouter fake-endpoint paths, `openrouter_single_agent` start path, async live local and OpenRouter fake-endpoint start with event tailing, artifact browser/content preview, local agent-turn steering artifacts, agent threads, event stream, approval queue actions, runtime status, domain packs, Tool Forge quarantine/promotion API, prompt registry register/eval API, and mission-control shell exist | Passed for local Dashboard v1 |
| Tool Forge | quarantine/promotion logic and tests | Passed |
| Prompt registry/evals | prompt registry and eval metrics with tests | Passed |
| Domain packs | code, ML, quant, security, business, RL, simulation packs, one validating example objective per domain, explicit disabled MCP/tool defaults, and schema tests | Passed |
| Reproducibility bundles | `arl bundle create`, `arl bundle validate`, `arl runs replay`, `bundle_manifest.json` read-only replay metadata, runtime versions, unknown/failure counts, non-replayable limitations, hashed `reproduction.md`, bundle manifest/hash validation, and event ledger integrity tests | Passed |
| Runtime hardening | dangerous flag tests in shim and copied native startup paths, security model, path traversal, MCP/tool permission tests | Passed for local policy/native startup scope |
| Windows-first local release | `package.json` CLI `bin`, `python/pyproject.toml`, `scripts/package-local-release.mjs`, `scripts/install-local.ps1`, `scripts/verify-local-release.mjs`, `scripts/sign-local-release.ps1`, `scripts/run-openrouter-smoke.ps1`, `SIGNING_STATUS.json`, `UPDATE_CHANNEL.json`, `VERIFY_RELEASE.ps1`, `RELEASE_CHECKSUMS.txt`, `npm.cmd run release:package`, release verify tests, temp installed-package `arl doctor`, update-check, and dry-run smoke | Passed for verified local dev package |
| npm/Python package metadata | `package.json` exposes `arl` bin; `python/pyproject.toml` defines `autoresearch-utils` | release package and Python metadata tests | Passed |
| Update checker | `packages/core/src/release/update-checker.mjs`, `arl release update-check`, `UPDATE_CHANNEL.json` | local manifest tests and installed-package update-check smoke | Passed |
| Optional Authenticode signing | Package supports Authenticode signing with `--sign-thumbprint` and reports signing state, but no CurrentUser code-signing certificate is available; current `SIGNING_STATUS.json` says `unsigned` | Passed for local dev release; optional production signing unavailable |
| Optional cloud/collaboration | explicitly not early | Not required now |

## Commands Verified

```powershell
.\.codex-tools\rg.exe --version
node .\packages\cli\src\arl.mjs doctor
node .\packages\cli\src\arl.mjs objective validate .\examples\objectives\code-bugfix.yaml
node .\packages\cli\src\arl.mjs run --dry-run .\examples\objectives\code-bugfix.yaml
node .\packages\cli\src\arl.mjs run --runtime app-server-shim .\examples\objectives\code-bugfix.yaml
node .\packages\cli\src\arl.mjs run --runtime bundled-codex .\examples\objectives\code-bugfix.yaml
node .\packages\cli\src\arl.mjs run --runtime arl-codexd .\examples\objectives\code-bugfix.yaml
node .\packages\cli\src\arl.mjs run --runtime multi-agent-shim .\examples\objectives\code-bugfix.yaml
node .\packages\cli\src\arl.mjs evidence check 20260507T194633Z-code-bugfix
node .\packages\cli\src\arl.mjs verify 20260507T194633Z-code-bugfix
node .\packages\cli\src\arl.mjs bundle create <run_id>
node .\packages\cli\src\arl.mjs bundle validate <run_id>
node .\packages\cli\src\arl.mjs runs replay <run_id>
node .\packages\cli\src\arl.mjs report open <run_id>
node .\packages\cli\src\arl.mjs approvals list --pending
node .\packages\cli\src\arl.mjs approvals respond <approval_id> deny test
node .\packages\cli\src\arl.mjs runtime install 0.1.0
node .\packages\cli\src\arl.mjs runtime pin 0.1.0
node .\packages\cli\src\arl.mjs run --runtime openrouter .\examples\objectives\code-bugfix-openrouter-smoke.yaml --model openai/gpt-5.4-mini
node .\packages\cli\src\arl.mjs preflight
npm.cmd test
npm.cmd run release:package -- --verify
node .\packages\cli\src\arl.mjs release verify .\dist\autoresearch-lab-0.1.0
node .\packages\cli\src\arl.mjs release update-check
"no" | powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\run-openrouter-smoke.ps1
Get-ChildItem Cert:\CurrentUser\My -CodeSigningCert
powershell -ExecutionPolicy Bypass -File .\scripts\build-native-pathguard.ps1
cargo check -p codex-exec --bin codex-exec
cargo check -p codex-app-server
cargo check -p codex-cli --bin codex
cargo check -p codex-exec --bin arl-codex-exec
cargo check -p codex-app-server --bin arl-codexd
cargo check -p codex-cli --bin arl-codex
cargo test -p codex-core arl_ --lib
cargo test -p codex-exec arl_ --bin arl-codex-exec
cargo test -p codex-app-server arl_ --bin arl-codexd
cargo check -p codex-mcp-server
cargo test -p codex-core --lib -- --test-threads=1
cargo test -p codex-core --test all -- --test-threads=1
cargo test -p codex-app-server --lib -- --test-threads=1
cargo test -p codex-app-server --test all -- --test-threads=1
cargo test -p codex-exec-server --lib -- --test-threads=1
cargo test -p codex-tui --lib -- --test-threads=1
cargo test -p codex-windows-sandbox --lib -- --test-threads=1
cargo test --workspace -- --test-threads=1
cargo run -p codex-exec --bin arl-codex-exec -- --arl-runtime-info
cargo run -p codex-app-server --bin arl-codexd -- --arl-runtime-info
```

Rust commands used:

```powershell
$env:Path = "$env:USERPROFILE\.cargo\bin;$env:Path"
$env:RUSTUP_TOOLCHAIN = "stable-x86_64-pc-windows-msvc"
$env:RUST_MIN_STACK = "33554432"
Remove-Item Env:CODEX_SANDBOX_NETWORK_DISABLED -ErrorAction SilentlyContinue
```

## Final Audit Outcome

The full local Autoresearch Lab objective is complete for the scoped `instructions.txt` deliverables. The approved live OpenRouter smoke passes, `arl preflight` reports `overall_status=ready`, the local test suite passes, and the local dev release verifies.

Important residual notes:

- copied upstream `codex-exec` and `codex-app-server` call `codex_core::arl` for startup metadata/policy/config-home checks, `codex-app-server` dispatches ARL extension methods natively, and native/JS evidence candidates cover the named runtime artifact categories; ARL candidate events are deliberately not persisted into replayable rollout history, and finalization hash-gates candidate promotion in the Autoresearch run-folder layer
- Phase 5, Phase 8, and Phase 9 are locally covered through the spec's mocked app-server, fixture multi-agent, dashboard stream gates, and the approved OpenRouter live-smoke gate
- there is a signing-capable local dev package; optional production Authenticode signing is unavailable because this machine has no CurrentUser code-signing certificate, so local release signing remains `unsigned` without blocking local-dev readiness
