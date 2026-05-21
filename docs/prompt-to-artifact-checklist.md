# Prompt to Artifact Checklist

Objective: build the fully specced Autoresearch Lab from `instructions.txt`, phase by phase, then fully test it.

Audit date: 2026-05-08

## Concrete Deliverables

| Spec Item | Artifact Evidence | Verification Evidence | Status |
| --- | --- | --- | --- |
| Product contract and non-goals | `docs/product-contract.md`, `docs/non-goals.md`, `SECURITY.md` | schema/objective tests and policy tests | Passed |
| Full upstream Codex audit | `upstream/openai-codex/`, `upstream/openai-codex.rev`, `docs/reference-analysis/*` | `arl codex upstream-status`; copied crate checks in full suite | Passed |
| Fork strategy and patch inventory | `docs/codex-fork-strategy.md`, `runtime/arl-codex/ARL_PATCHES.md`, `runtime/arl-codex/ARL_PATCHSET.json` | `arl codex patch-status`; runtime patch inventory test | Passed for shim/orchestrator map |
| Foundation schemas | `schemas/*.schema.json` | schema validation tests | Passed |
| Objective examples | `examples/objectives/*.yaml` | every supported domain has a validating objective | Passed |
| Dry-run app | `DryRunRuntimeAdapter`, `.arl/runs/*` run folders | dry-run CLI and verifier tests | Passed |
| External Codex adapter | `ExternalCodexExecAdapter` | fake Codex JSONL adapter test | Passed for fake adapter |
| Real external Codex smoke | optional/manual `codex exec` command named in Phase 2 | automated fake-Codex JSONL adapter coverage is the required local gate | Optional/manual, not a completion blocker |
| Real OpenRouter model smoke | external model-backed OpenRouter command using `examples/objectives/code-bugfix-openrouter-smoke.yaml`; guarded manual helper `scripts/run-openrouter-smoke.ps1` | approved live run `20260508T125824861Z-huk1-code-bugfix-openrouter-smoke` passed with recorded model `openai/gpt-5.4-mini-20260317`; fake-endpoint tests pass; helper refusal test passes for mismatched approval text; preflight reports `openrouter_live_smoke_status=ready` | Passed |
| Bundled Codex runtime | `runtime/arl-codex/shim`, copied upstream source, binary aliases | `arl run --runtime bundled-codex`; runtime metadata smoke | Passed for local metadata smoke |
| Forked `arl-codexd` runtime alias | `arl run --runtime arl-codexd`, app-server shim | app-server and dashboard runtime alias tests | Passed for local shim |
| Deep upstream Codex crate patching | upstream source copied; ARL shim and aliases exist; `codex-core/src/arl.rs` adds native ARL metadata/policy/event/evidence-candidate/config-home helpers; copied protocol adds `ArlEvidenceCandidate` events; native `Session::send_event` emits evidence candidates for patch, command/test, MCP, and final-message source events; rollout trace classifies candidates while rollout persistence excludes them from replayable history; copied MCP server accepts the event type; copied `exec/src/main.rs` and `app-server/src/main.rs` call `codex_core::arl`, block dangerous modes, and map `ARL_CODEX_HOME` to upstream `CODEX_HOME`; `app-server/src/arl_protocol.rs` adds native ARL method registry and handler; `message_processor.rs` dispatches ARL JSON-RPC methods | ARL-focused Rust tests; `cargo check -p codex-mcp-server`; focused upstream crate suites; full `cargo test --workspace -- --test-threads=1`; `ARL_PATCHSET.json` records remaining hash-promotion gap | Passed for copied native workspace scope |
| App-server dashboard integration | `packages/appserver-client`, `services/orchestrator`, dashboard API | JSON-RPC, app-server session, dashboard API tests | Passed for local shim |
| Permission compiler and sandbox hardening | `permissions/policy.mjs`, native pathguard, Rust dangerous flag guard, explicit MCP/tool manifest gates | command/network/MCP/tool/approval/path/secret tests; native pathguard tests | Passed for local policies |
| Evidence kernel | claims/evidence schemas and core evidence health | evidence health/hash tests | Passed |
| Hypothesis and experiment loop | `artifacts/hypotheses.json`, `artifacts/experiment_plan.json` | dry-run/app-server/multi-agent run tests | Passed |
| Verifier and replication | `verifier_report.json`, `verifyRun`, `arl verify`, `arl runs replay` | verifier, bundle, ledger integrity tests | Passed |
| Multi-agent lab | `multi-agent-shim`, eight configured roles, typed artifacts | multi-agent app-server tests | Passed for deterministic shim |
| Dashboard v1 | mission-control UI, rich objective editor, all named Phase 9 view surfaces, static accessibility smoke, run detail, local agent-turn steering, claims/evidence/events/agents/artifacts/approvals/runtime/domain/tool/prompt APIs, local runtime start paths, OpenRouter fake-endpoint start path with model/reasoning controls, `openrouter_single_agent` start path, async live local and OpenRouter fake-endpoint runs with SSE tailing | dashboard static/API tests | Passed for local Dashboard v1 |
| Tool Forge | `packages/core/src/tool-forge`, dashboard quarantine/promote API | promotion blocking and dashboard API tests | Passed |
| Prompt Registry and evals | `prompt-registry`, dashboard register/evaluate API | prompt hash/eval tests | Passed |
| Domain packs | `python/domain_packs/*`, one objective per domain, explicit disabled MCP/tool defaults | domain schema and objective coverage tests | Passed |
| Reproducibility bundles | `bundle_manifest.json`, hashed `reproduction.md`, read-only replay metadata, runtime versions, unknown/failure counts, non-replayable limitations, ledger integrity | bundle create/validate/replay tests | Passed |
| Runtime hardening | dangerous flag block, native startup policy tests, pathguard, patch inventory | Rust/Node/native tests | Passed for local shim/native startup/policy scope |
| Completion preflight | `packages/core/src/preflight/index.mjs`, `arl preflight`, dashboard `/api/preflight` | core/CLI/dashboard tests; current output reports unsigned release metadata, no code-signing certs, exact OpenRouter command, guarded helper command, verified live OpenRouter smoke run, and `overall_status=ready`; live-smoke detection requires a verified `openrouter.ai` run, not a localhost fake endpoint | Passed |
| Local release | `dist/autoresearch-lab-0.1.0`, npm CLI bin metadata, Python package metadata, checksums, verifier, installer script, signing-status manifest, update-channel manifest, signing script, guarded OpenRouter smoke helper | release package, release verify, temp install `arl doctor`, update-check, installed dry-run tests, and smoke-helper approval refusal test | Passed for verified local package |
| npm/Python package metadata | root `package.json` bin maps `arl`; `python/pyproject.toml` packages `autoresearch_utils` | release-package test and Python metadata test | Passed |
| Update checker | `UPDATE_CHANNEL.json`, `checkForUpdates`, `arl release update-check` | local manifest comparison tests, CLI status tests, installed-package smoke | Passed |
| Optional Authenticode signing | `SIGNING_STATUS.json`, `scripts/sign-local-release.ps1`, package `--sign-thumbprint` support | current machine has no CurrentUser code-signing certificate; package reports `signing=unsigned` | Passed for local dev release; optional production signing unavailable |
| Cloud/collaboration | optional in instructions | intentionally not implemented | Not required now |

## Residual Manual or Weakly Verified Items

- Live OpenRouter smoke is no longer blocked: the approved run `20260508T125824861Z-huk1-code-bugfix-openrouter-smoke` passed and `arl preflight` now reports `openrouter_live_smoke_status=ready`; `scripts/run-openrouter-smoke.ps1` remains packaged as a guarded manual path and refuses mismatched approval text before starting a run.
- Live external Codex smoke is optional/manual in Phase 2 and is not treated as a hard completion blocker.
- Native copied `codex-core` now has ARL metadata/policy/event/evidence-candidate/config-home helpers, copied protocol has `ArlEvidenceCandidate` events, copied `Session::send_event` emits candidates from patch, command/test, MCP, and final-message source events, rollout trace classifies candidates while rollout persistence excludes them from replayable history, copied `codex-exec` and `codex-app-server` call `codex_core::arl` during startup and map `ARL_CODEX_HOME` to upstream `CODEX_HOME`, copied `codex-app-server` routes ARL extension methods through `MessageProcessor`, JS event mappers classify the same runtime categories, and finalization hash-gates promotion into `evidence.json`.
- Full copied-upstream `cargo test --workspace -- --test-threads=1` now passes after removing the remote marketplace dependency from one app-server unit test and skipping only the host-specific Windows legacy `cmd.exe` token error.
- Dashboard v1 is locally functional, includes the named Phase 9 surfaces and accessibility smoke, can start local, fake-endpoint OpenRouter, and `openrouter_single_agent` runs, can tail async local/OpenRouter events, and can record evidence-linked local steering turns.
- Release packaging is hash-verified and signing-capable; the current package is not Authenticode-signed because no CurrentUser code-signing certificate is available, but Phase 15 only requires installer/dev setup.
- `arl preflight` is available as the repeatable current-state gate; it now reports `overall_status=ready` with the verified live third-party OpenRouter smoke recorded.
