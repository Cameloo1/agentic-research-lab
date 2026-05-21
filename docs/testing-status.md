# Testing Status

Last local Autoresearch gate:

```powershell
npm.cmd test
npm.cmd run release:package -- --verify
node .\packages\cli\src\arl.mjs release verify .\dist\autoresearch-lab-0.1.0
node .\packages\cli\src\arl.mjs preflight
node .\packages\cli\src\arl.mjs release update-check
node .\packages\cli\src\arl.mjs run --runtime openrouter .\examples\objectives\code-bugfix-openrouter-smoke.yaml --model openai/gpt-5.4-mini
```

Observed local result:

- `npm.cmd test`: all local Autoresearch tests passed; Node reported 70 passed tests, and Python reported 5 passed tests
- `npm.cmd run release:package -- --verify`: `files=152`, `verified=true`, `checked_files=152`, `signing=unsigned`
- `arl release verify`: `verified=true`, `checked_files=152`, `signing=unsigned`
- `arl preflight`: `release_verified=true`, `release_checked_files=152`, `release_signing=unsigned`, `release_signing_required_for_local_dev=false`, `code_signing_certificates=0`, `openrouter_live_smoke_status=ready`, `openrouter_live_smoke_run=20260508T125824861Z-huk1-code-bugfix-openrouter-smoke`, `openrouter_live_smoke_recorded_model=openai/gpt-5.4-mini-20260317`, `overall_status=ready`
- `arl release update-check`: `status=current`, `update_available=false`, `current_version=0.1.0`, `latest_version=0.1.0`, `channel=dev`
- live OpenRouter smoke: run `20260508T125824861Z-huk1-code-bugfix-openrouter-smoke`, `runtime=openrouter_model`, `model=openai/gpt-5.4-mini-20260317`, `verifier=passed`

Covered gates:

- Rust shim unit tests
- Rust shim binary build
- copied upstream `codex-exec` `cargo check`
- copied upstream `codex-app-server` `cargo check`
- copied upstream `codex-cli` `cargo check`
- copied upstream `codex-core` ARL metadata, policy, event envelope, and evidence-candidate hook tests
- copied upstream `codex-core` native `ArlEvidenceCandidate` protocol-event mapper and central `send_event` emission tests
- copied upstream `codex-core` ARL config-home isolation helper tests
- copied upstream `codex-exec` ARL startup tests for `arl-codex-exec`
- copied upstream `codex-app-server` ARL protocol registry tests
- copied upstream `codex-app-server` ARL startup tests for `arl-codexd`
- copied upstream `codex-app-server` native `MessageProcessor` dispatch test for ARL JSON-RPC methods
- copied upstream `codex-mcp-server` exhaustive protocol-event handling for `ArlEvidenceCandidate`
- copied upstream `codex-core` full library suite
- copied upstream `codex-core` full integration test suite
- copied upstream `codex-app-server` full library suite
- copied upstream `codex-app-server` full integration test suite
- copied upstream `codex-exec-server` full library suite
- copied upstream `codex-tui` full library suite
- copied upstream `codex-windows-sandbox` full library suite
- copied upstream full `cargo test --workspace`
- copied upstream ARL binary alias checks for `arl-codex-exec`, `arl-codexd`, and `arl-codex`
- copied upstream `arl-codex-exec` and `arl-codexd` native `--arl-runtime-info` smokes
- ARL patchset inventory maps all eight instruction patch points to evidence and tests
- `arl-codex-exec` metadata smoke
- dangerous mode rejection
- `arl-codexd` JSON-RPC extension smoke
- `bundled-codex` runtime alias smoke with persisted runtime metadata evidence
- `arl-codexd` final runtime alias smoke through controlled app-server path
- CLI runtime install/pin manifest smoke
- `app-server-shim` runtime path with initialize, run attach/status, thread creation, fixture turn stream, policy get/set, evidence list, approval response, raw/mapped event persistence
- `openrouter_single_agent` runtime path with a model-backed single-agent artifact, supported claim, verifier pass, CLI wiring, dashboard start API, and UI runtime option
- `multi-agent-shim` fixture with eight roles, separate app-server threads, typed artifacts, budget checks, and handoff-cycle checks
- objective schema validation
- every supported domain has at least one validating example objective
- dry-run CLI run folder generation
- run cancellation manifest/event persistence
- fake external Codex JSONL adapter
- OpenRouter runtime fake-server adapter and CLI tests
- OpenRouter runtime live-endpoint permission guard and allowlisted live-smoke objective fixture
- event mapping, runtime evidence-candidate classification, and run-folder/hash-gated candidate promotion
- evidence health
- command, network, MCP, tool, approval, path, and secret policy checks
- verifier checks
- Python utilities
- dashboard static smoke
- dashboard Phase 9 named surface coverage and static accessibility smoke
- dashboard dev-server API/static smoke
- dashboard rich objective editor static controls
- dashboard objective listing, rich objective creation, start-run API, artifact-list API, and artifact-content preview API smoke
- dashboard run event SSE replay API smoke
- dashboard local agent-turn steering API smoke with evidence-linked artifact refresh
- dashboard objective creation and approval decision API smoke
- dashboard multi-agent thread summary API smoke
- dashboard runtime, domain-pack, Tool Forge quarantine/promotion, and prompt registry register/eval API smoke
- dashboard preflight API smoke with live OpenRouter approval and guarded helper commands surfaced
- dashboard bundled and arl-codexd runtime start API smoke
- dashboard OpenRouter model runtime start API smoke with fake endpoint, model, and reasoning controls
- dashboard asynchronous live OpenRouter fake-endpoint start with SSE tail-until-completion smoke
- dashboard asynchronous live local `arl_codexd` and `multi_agent_shim` starts with SSE tail-until-completion smoke
- CLI approval list/respond smoke
- CLI bundle create/validate, read-only replay, report-open, runtime-version, unknown/failure, and non-replayable limitation smoke
- event ledger integrity validation during bundle/replay checks
- domain pack schema validation
- permission manifests require explicit disabled/gated MCP and tool-manifest defaults
- pathguard static/fixture checks
- native C++ pathguard build through Visual Studio BuildTools CMake
- compiled native pathguard fixture checks
- local release package manifest/launcher/install-doc/checksum/verifier generation
- local release npm CLI `bin` metadata and Python `pyproject.toml` package metadata
- local release update-channel manifest and manifest-only update checker
- local release signing-status manifest and Authenticode signing script generation
- local release hash verification through core API and verifier script
- guarded OpenRouter smoke helper refuses mismatched approval text before starting a run
- installed release smoke: `arl doctor` and code objective dry-run from temp Windows install
- preflight blocker summary with release verification, signing readiness, OpenRouter key presence, explicit-approval status, guarded helper command, and secret redaction tests
- preflight detects verified live OpenRouter smokes from `.arl/runs/*` only when the run used `https://openrouter.ai/...` and has expected OpenRouter artifacts, evidence, claims, evidence health, and a non-failing verifier; localhost fake-endpoint runs do not satisfy the live-smoke gate

Latest copied-upstream Rust verification:

```powershell
$env:Path = "$env:USERPROFILE\.cargo\bin;$env:Path"
$env:RUSTUP_TOOLCHAIN = "stable-x86_64-pc-windows-msvc"
$env:RUST_MIN_STACK = "33554432"
Remove-Item Env:CODEX_SANDBOX_NETWORK_DISABLED -ErrorAction SilentlyContinue
cargo check -p codex-mcp-server
cargo test -p codex-core --lib -- --test-threads=1
cargo test -p codex-core --test all -- --test-threads=1
cargo test -p codex-app-server --lib -- --test-threads=1
cargo test -p codex-app-server --test all -- --test-threads=1
cargo test -p codex-exec-server --lib -- --test-threads=1
cargo test -p codex-tui --lib -- --test-threads=1
cargo test -p codex-windows-sandbox --lib -- --test-threads=1
cargo test --workspace -- --test-threads=1
```

Observed results:

- `codex-core --lib`: 1687 passed, 5 ignored
- `codex-core --test all`: 679 passed, 32 ignored
- `codex-app-server --lib`: 215 passed
- `codex-app-server --test all`: 451 passed, 6 ignored
- `codex-exec-server --lib`: 60 passed
- `codex-tui --lib`: 2266 passed, 5 ignored; `insta` still prints two legacy snapshot-format notices, but the focused target exits successfully
- `codex-windows-sandbox --lib`: 71 passed, 2 ignored; the legacy non-tty `cmd.exe` test skips only the host-specific `CreateRestrictedToken failed: 87` condition and still fails on other spawn errors
- full `cargo test --workspace -- --test-threads=1`: passed after the app-server marketplace-import fixture and Windows sandbox host-compatibility fixes; in the Codex shell the inherited `CODEX_SANDBOX_NETWORK_DISABLED` flag was removed from the test process first so upstream user-shell env tests see the expected clean environment; cargo still prints known output filename collision warnings, sandbox tests print `ERROR: Access denied` lines, and TUI still prints two legacy `insta` snapshot-format notices

Blocked/manual gates:

- Real external Codex smoke: optional/manual in Phase 2; fake-Codex JSONL coverage is the automated local gate.
- Real OpenRouter model-backed smoke: passed after explicit user approval, with preflight recognizing the verified `openrouter.ai` run ledger entry.
- Optional production Authenticode signing: signing path exists, but the current package is unsigned because no CurrentUser code-signing certificate is available on this machine. This is reported as release metadata, not a blocker for the local dev release required by Phase 15.
