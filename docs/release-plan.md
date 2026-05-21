# Release Plan

## Windows First

Autoresearch targets Windows first because this workspace is Windows.

Release artifacts:

- `arl` CLI
- npm CLI package metadata
- Python utilities package metadata
- dashboard section
- schemas
- examples
- docs
- installer/dev setup
- update checker
- runtime shims: `arl-codexd` and `arl-codex-exec`

## Local Package

Create a local package:

```powershell
npm.cmd run release:package
```

This writes `dist/autoresearch-lab-0.1.0/` with command launchers, dashboard files, schemas, examples, npm CLI metadata, Python utilities and `pyproject.toml`, docs, runtime metadata, ARL patch inventory/source snippets, built Rust shim binaries when present, the native pathguard binary when built, and a release manifest with file hashes.

Verify the local package:

```powershell
node .\packages\cli\src\arl.mjs release verify .\dist\autoresearch-lab-0.1.0
powershell -ExecutionPolicy Bypass -File .\dist\autoresearch-lab-0.1.0\VERIFY_RELEASE.ps1 -ReleaseRoot .\dist\autoresearch-lab-0.1.0
```

The package includes `RELEASE_CHECKSUMS.txt`, `RELEASE_MANIFEST.json`, and `VERIFY_RELEASE.ps1`.
It also includes `UPDATE_CHANNEL.json` for manifest-only update checks:

```powershell
node .\packages\cli\src\arl.mjs release update-check
```

The update checker reports whether the local version is current against a channel manifest. It
does not automatically download or install updates.

It also includes `SIGNING_STATUS.json` and `scripts/sign-local-release.ps1`. By default
`SIGNING_STATUS.json` reports `unsigned`. To Authenticode-sign the installer scripts during
packaging, provide a CurrentUser code-signing certificate thumbprint:

```powershell
npm.cmd run release:package -- --verify --sign-thumbprint <thumbprint> --timestamp-server http://timestamp.digicert.com
```

Use `--sign-include-binaries` only when the release should also sign the bundled `.exe` files.
The verifier reports signing status but does not treat unsigned development packages as hash
failures.

Run the dashboard from the package or source checkout:

```powershell
node .\packages\cli\src\arl.mjs dashboard dev --port 4177
```

The package includes `scripts/install-local.ps1` for a local copy install:

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\install-local.ps1 -SourceRoot . -InstallRoot "$env:LOCALAPPDATA\AutoresearchLab"
```

The installer does not reinstall Rust, Node, Python, or Codex.

The package also includes `scripts/run-openrouter-smoke.ps1` for the manual live OpenRouter gate. The helper prints the exact third-party export approval sentence, refuses mismatched input, and only then runs:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\run-openrouter-smoke.ps1
```

Equivalent manual commands:

```powershell
node .\packages\cli\src\arl.mjs run --runtime openrouter .\examples\objectives\code-bugfix-openrouter-smoke.yaml --model openai/gpt-5.4-mini
node .\packages\cli\src\arl.mjs preflight
```

## Remaining Release Gaps

This is still a local development package unless a real code-signing certificate is supplied at package time. The native C++ pathguard binary is built by `scripts/build-native-pathguard.ps1` when Visual Studio BuildTools are present. Release verification checks package hashes and reports Authenticode signing status.
