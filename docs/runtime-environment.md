# Runtime Environment

Autoresearch runtime state is isolated under `ARL_HOME`, defaulting to `.arl/`.

```text
.arl/
  codex-home/
    profiles/
  runs/
  runtime/
  bundles/
```

Generated environment:

- `ARL_HOME`
- `ARL_RUN_ID`
- `ARL_WORKSPACE_ROOT`
- `ARL_CODEX_HOME`

For copied native ARL binaries, `ARL_CODEX_HOME` is mapped to upstream `CODEX_HOME` during startup. This keeps Codex profiles and runtime state under the run-scoped ARL home instead of the user's normal Codex home.

Default policy:

- sandbox: `workspace-write`
- network: `none`
- approval policy: `never` for dry-run and controlled tests
- MCP: disabled
- secrets: none unless explicitly allowlisted

## Local App-Server Shim

`arl run --runtime app-server-shim <objective.yaml>` starts the built `arl-codexd` shim over stdio JSON-RPC, initializes it, attaches the run, creates a role thread, starts a fixture turn, receives app-server notifications, and persists:

- `logs/appserver-raw.jsonl`
- `logs/appserver-events.jsonl`
- `claims.json` entry `claim_appserver_001`
- `evidence.json` entry `evidence_appserver_001`

This mode proves the local app-server control plane and event persistence. It does not execute a model-backed Codex turn.

## Bundled and Forked Runtime Aliases

`arl run --runtime bundled-codex <objective.yaml>` checks the pinned local `arl-codex-exec` binary with `--arl-runtime-info`, persists `logs/bundled-runtime-info.json`, and adds evidence-backed runtime-presence claims. It proves local bundled runtime control, not model correctness.

`arl run --runtime arl-codexd <objective.yaml>` uses the controlled app-server path and records the final `arl_codexd` runtime kind in the run manifest/report. This gives the CLI and dashboard the final runtime name while the current implementation still uses the local shim instead of a deeply patched upstream app-server crate.

Runtime install and pin metadata is stored under `.arl/runtime/`:

```powershell
node .\packages\cli\src\arl.mjs runtime install 0.1.0
node .\packages\cli\src\arl.mjs runtime pin 0.1.0
```

## Multi-Agent Shim

`arl run --runtime multi-agent-shim <objective.yaml>` creates one app-server shim thread per configured role:

- Principal Investigator
- Planner
- Builder
- Verifier
- Reviewer
- Evidence Librarian
- Toolsmith
- Domain Specialist

It writes `artifacts/multi_agent_plan.json`, one typed artifact record under `artifacts/agents/`, app-server event logs, and evidence-backed claims. Budget and handoff cycle checks run before the fixture starts.

## Cancellation

`arl runs cancel <run_id> [reason]` marks a run manifest as `cancelled` and appends a `run.cancelled` event to the run ledger. It does not kill a detached external model process; live process cancellation must be wired through the active runtime session.

## Read-Only Replay and Reports

`arl runs replay <run_id>` inspects the run ledger without starting agents. It reports manifest status, runtime kind, event count, verifier status, and bundle validation state.

`arl report open <run_id>` prints the local report path and report contents without launching a GUI application.

## Approval Queue

Dashboard approval requests are stored under `.arl/approvals/`:

- `queue.json`
- `approval-events.jsonl`

The local dashboard can list approval requests and persist `approve_once`, `approve_for_run`, or `deny` decisions. This covers the dashboard approval lifecycle for local fixtures; it does not yet bridge live upstream Codex approval prompts from a model-running app-server session.

The CLI mirrors the same queue:

```powershell
node .\packages\cli\src\arl.mjs approvals list --pending
node .\packages\cli\src\arl.mjs approvals respond <approval_id> deny "reason"
```

## Reproducibility Bundles

`arl bundle create <run_id>` writes `bundle_manifest.json` and `reproduction.md` into the run folder. The bundle manifest records read-only replay mode, runtime versions, unknown/failure counts, non-replayable limitations, and the hash for `reproduction.md`. `arl bundle validate <run_id>` recomputes hashes and fails if a listed artifact is missing or changed.

## OpenRouter Model Runtime

`arl run --runtime openrouter <objective.yaml> --model openai/gpt-5.4-mini` calls the OpenRouter chat-completions API through `OPENROUTER_API_KEY`. The CLI loads `.env.local` and `.env` into missing environment variables without printing secret values. Live OpenRouter endpoints require the objective permission manifest to allow `openrouter.ai`; use `examples/objectives/code-bugfix-openrouter-smoke.yaml` for the manual smoke gate.

Artifacts:

- `logs/openrouter-request.json` with `Authorization` redacted
- `logs/openrouter-response.raw.json`
- `logs/openrouter-response.json`
- `artifacts/final-message.md`
- evidence entries for the response and final message
- supported transport claim plus a `not_tested` correctness claim

Reasoning controls are opt-in with `--reasoning <effort>`. The local test suite uses a fake OpenRouter server. The live network smoke is a manual gate because it sends objective data to a third-party model service.

Manual smoke command:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\run-openrouter-smoke.ps1
```

Equivalent manual commands:

```powershell
node .\packages\cli\src\arl.mjs run --runtime openrouter .\examples\objectives\code-bugfix-openrouter-smoke.yaml --model openai/gpt-5.4-mini
node .\packages\cli\src\arl.mjs preflight
```

Codex sessions must get explicit approval for this exact export before running it:

```text
I approve running the live OpenRouter smoke test using .env.local OPENROUTER_API_KEY and sending examples/objectives/code-bugfix-openrouter-smoke.yaml objective data to OpenRouter model openai/gpt-5.4-mini.
```

`arl preflight` rejects localhost fake-endpoint runs for this gate. It requires a verified run ledger from `openrouter.ai` with redacted OpenRouter request/response logs, `artifacts/final-message.md`, `claims.json`, `evidence.json`, healthy evidence, and a non-failing verifier report.
