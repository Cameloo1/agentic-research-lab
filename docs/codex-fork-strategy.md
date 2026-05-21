# Codex Fork Strategy

## Strategy

1. Analyze upstream OpenAI Codex before patching.
2. Build Autoresearch schemas, run folders, evidence kernel, dashboard, and adapter contracts first.
3. Use `ExternalCodexExecAdapter` only as a bootstrap bridge.
4. Create `runtime/arl-codex/` from a pinned upstream commit.
5. Apply a narrow ARL patchset and keep it upstream-mergeable.
6. Preserve Apache-2.0 license and notice obligations.

## Patch Points

- binary names: `arl-codexd`, `arl-codex-exec`
- isolated runtime home
- `ARL_RUN_ID` propagation
- `--arl-run-root` flag
- ARL event envelope export
- app-server methods: `arl.runtime.info`, `arl.run.attach`
- policy guard blocking dangerous modes by default
- evidence and artifact hooks
- dashboard streaming metadata

The machine-readable inventory is `runtime/arl-codex/ARL_PATCHSET.json`. `arl codex patch-status` reads that file and reports the eight instruction patch points, implementation evidence, tests, and known gaps.

## Upstream Sync Gate

Every sync must record upstream SHA, patch status, upstream test status, ARL runtime test status, sandbox regression status, protocol compatibility status, and migration notes.
