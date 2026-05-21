# Dashboard Spec

The dashboard is mission control for Autoresearch.

## Views

- overview
- objectives
- runs
- run detail
- live event stream
- agent threads
- hypotheses
- experiments
- evidence health
- claims table
- artifact browser
- verifier panel
- approval queue
- runtime settings
- Tool Forge
- prompt registry
- domain packs

## Local Dev Server

Run:

```powershell
node .\packages\cli\src\arl.mjs dashboard dev --port 4177
```

The dev server serves `packages/ui-autoresearch/` and exposes:

- `GET /api/health`
- `GET /api/objectives`
- `POST /api/objectives`
- `GET /api/runs`
- `POST /api/runs/start`
- `POST /api/runs/start-live`
- `GET /api/runs/{run_id}`
- `GET /api/runs/{run_id}/artifacts`
- `GET /api/runs/{run_id}/artifact?path=artifacts/final-message.md`
- `GET /api/runs/{run_id}/events/stream`
- `POST /api/runs/{run_id}/agent-turn`
- `GET /api/approvals`
- `POST /api/approvals`
- `POST /api/approvals/respond`
- `GET /api/runtime`
- `GET /api/preflight`
- `GET /api/domain-packs`
- `GET /api/tool-forge`
- `POST /api/tool-forge`
- `POST /api/tool-forge/promote`
- `GET /api/prompt-registry`
- `POST /api/prompt-registry`
- `POST /api/prompt-registry/evaluate`

The browser UI fetches real `.arl/runs/*` manifests, claims, evidence, app-server event logs, artifact lists, artifact file contents, agent-thread summaries, objective titles, runtime status, preflight status, domain pack summaries, Tool Forge records, prompt registry records, and evidence health when the API is available. The runtime settings view shows the OpenRouter live-smoke status, approval state, and guarded helper command from `/api/preflight`. The local API can create objective YAML files under `.arl/objectives/` with domain, risk, budget, required-output, and command-permission controls, start local `dry_run`, `app_server_shim`, `bundled_codex`, `arl_codexd`, `multi_agent_shim`, `openrouter_model`, and `openrouter_single_agent` runs, pass model/reasoning controls to the model runtime, start asynchronous live dashboard runs for the same local runtimes, replay or tail run events as server-sent events, preview run artifacts, record local dashboard-steered agent turns as evidence-linked artifacts, approve or deny queued approval requests, quarantine/promote Tool Forge records, and register/evaluate prompt templates. It falls back to the dry-run fixture when opened directly from disk.

The local dashboard shell includes the named Phase 9 views and a static accessibility smoke test for labeled controls, unique IDs, live regions, and valid navigation anchors. Phase 9 local gates are covered by dashboard static/API tests, app-server event stream tests, approval interaction tests, and local/fake-endpoint runtime starts. The remaining live model-backed coverage is the explicit third-party OpenRouter smoke gate reported by preflight.
