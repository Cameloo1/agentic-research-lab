# Autoresearch Lab

Autoresearch Lab is a Codex-native, local-first, auditable research operating system where agents turn objectives into hypotheses, experiments, artifacts, metrics, logs, and evidence-linked reports.

This repository implements the staged architecture in `instructions.txt`. The current build includes the product contract, upstream Codex audit, schemas, dry-run runtime, dashboard shell, app-server client/orchestrator scaffolding, built ARL runtime shims, copied Codex native ARL startup/protocol/config-home/evidence-candidate patches, native source-event evidence candidates, OpenRouter model runtime plumbing, examples, release packaging with signing-status support, and tests. Real live model-backed runtime smoke tests remain gated separately; Authenticode signing is supported for production-style packages when a CurrentUser code-signing certificate is available.

## Quick Start

```powershell
$env:Path = "$env:USERPROFILE\.cargo\bin;$env:Path"
npm.cmd test
node .\packages\cli\src\arl.mjs doctor
node .\packages\cli\src\arl.mjs objective validate .\examples\objectives\code-bugfix.yaml
node .\packages\cli\src\arl.mjs run --dry-run .\examples\objectives\code-bugfix.yaml
node .\packages\cli\src\arl.mjs run --runtime app-server-shim .\examples\objectives\code-bugfix.yaml
node .\packages\cli\src\arl.mjs run --runtime bundled-codex .\examples\objectives\code-bugfix.yaml
node .\packages\cli\src\arl.mjs run --runtime arl-codexd .\examples\objectives\code-bugfix.yaml
node .\packages\cli\src\arl.mjs run --runtime multi-agent-shim .\examples\objectives\code-bugfix.yaml
node .\packages\cli\src\arl.mjs bundle create <run_id>
node .\packages\cli\src\arl.mjs runs replay <run_id>
node .\packages\cli\src\arl.mjs approvals list --pending
node .\packages\cli\src\arl.mjs runtime install 0.1.0
node .\packages\cli\src\arl.mjs runtime pin 0.1.0
node .\packages\cli\src\arl.mjs preflight
node .\packages\cli\src\arl.mjs dashboard dev --port 4177
powershell -ExecutionPolicy Bypass -File .\scripts\build-native-pathguard.ps1
npm.cmd run release:package -- --verify
node .\packages\cli\src\arl.mjs release verify .\dist\autoresearch-lab-0.1.0
node .\packages\cli\src\arl.mjs release update-check
```

The dry-run command creates a complete run folder under `.arl/runs/` without executing Codex or shell commands. Generated run reports and logs stay in `.arl/runs/` unless they are deliberately promoted into a stable public fixture. The app-server shim command exercises the local `arl-codexd` JSON-RPC control plane and persists streamed event logs without model execution. The bundled runtime command smokes the pinned local `arl-codex-exec` binary for ARL metadata. The `arl-codexd` command exposes the final runtime name over the same controlled local app-server path. The multi-agent shim creates separate role threads and typed artifacts through the same local control plane. The preflight command reports the current release/signing/OpenRouter blocker state without printing secret values. The release update checker reads `UPDATE_CHANNEL.json` and reports version/channel status without downloading or installing updates. The OpenRouter runtime uses `OPENROUTER_API_KEY` from the environment or `.env.local`, redacts request logs, and requires objective network permission for live OpenRouter endpoints; copy `.env.example` to `.env.local` for local-only secret storage. `openrouter-agent` additionally persists a single-agent artifact and supported orchestration claim. A live third-party smoke still requires explicit approval in this Codex session. The dashboard command serves the local mission-control UI and can start or tail local and OpenRouter run folders through a local API.

## Manual Live OpenRouter Smoke

This gate sends objective data to OpenRouter using `OPENROUTER_API_KEY` from the environment or `.env.local`. In Codex sessions, approve that exact third-party export before running it:

```text
I approve running the live OpenRouter smoke test using .env.local OPENROUTER_API_KEY and sending examples/objectives/code-bugfix-openrouter-smoke.yaml objective data to OpenRouter model openai/gpt-5.4-mini.
```

Then run:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\run-openrouter-smoke.ps1
```

Equivalent manual commands:

```powershell
node .\packages\cli\src\arl.mjs run --runtime openrouter .\examples\objectives\code-bugfix-openrouter-smoke.yaml --model openai/gpt-5.4-mini
node .\packages\cli\src\arl.mjs preflight
```

`arl preflight` only accepts the live smoke when the run ledger shows a verified `openrouter.ai` endpoint, required OpenRouter request/response artifacts, final message, claims, evidence, and a non-failing verifier report.

For Rust commands in this workspace, put Cargo's bin folder at the front of the current PowerShell PATH first:

```powershell
$env:Path = "$env:USERPROFILE\.cargo\bin;$env:Path"
```

## Project Shape

```text
docs/                       Product, architecture, security, evidence, fork docs
upstream/openai-codex.rev    Pinned upstream commit; local checkout is ignored
runtime/arl-codex/           Future fork location and patch notes
packages/core/               Autoresearch core runtime and evidence model
packages/cli/                `arl` CLI control plane
packages/ui-autoresearch/    Static dashboard shell for sample run inspection
services/orchestrator/       Orchestration entry points
python/autoresearch_utils/   Python report/event/metric/verifier helpers
native/pathguard/            C++ path boundary guard source
schemas/                     JSON schemas for contracts and run artifacts
examples/                    Objective and dry-run fixtures
tests/                       Node/Python/static test suite
```

## Root Invariant

Every claim is supported, partially supported, contradicted, not tested, or unknown. Unsupported claims stay visible instead of being hidden or upgraded.
