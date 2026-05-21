# Run Folder Spec

Each run is immutable except for append-only ledgers and explicit status updates in `manifest.json`.

Run IDs include an ISO timestamp, a process-local uniqueness tag, and the objective ID so concurrent local test/API runs cannot collide.

```text
.arl/runs/{run_id}/
  objective.yaml
  manifest.json
  workspace/
  artifacts/
    hypotheses.json
    experiment_plan.json
    final-message.md
  logs/
  events.jsonl
  codex-events.jsonl
  claims.json
  evidence.json
  verifier_report.json
  report.md
  environment.json
  hashes.json
```

Dry-run mode creates all required files without shell or Codex execution.
