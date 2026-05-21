# arl-codex Runtime

This folder contains the pinned upstream Codex source copy and the first ARL runtime shim.

Pinned upstream commit:

```text
163eac9306e86b38c5ab3986eefd5fd3be616b06
```

Included source:

- `codex-rs/`
- `codex-cli/`
- `sdk/`
- `patches/`
- upstream `LICENSE`
- upstream `NOTICE`

Built ARL shim binaries:

- `shim/target/debug/arl-codex-exec.exe`
- `shim/target/debug/arl-codexd.exe`

The shim is not the final deep Codex fork patch. It is the first buildable ARL runtime layer: it exposes ARL runtime metadata, blocks dangerous modes before delegation, writes ARL runtime events, and implements minimal `arl.runtime.info` / `arl.run.attach` JSON-RPC extension methods.

Full upstream patching remains gated behind focused Rust changes in `codex-rs/cli`, `codex-rs/exec`, `codex-rs/app-server`, and `codex-rs/app-server-protocol`.
