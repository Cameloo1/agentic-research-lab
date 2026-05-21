import path from "node:path";
import { spawnSync } from "node:child_process";
import { cp, rm } from "node:fs/promises";
import { ensureDir, pathExists, readJson, sha256File, walkFiles, writeJson, writeText } from "../fs-utils.mjs";

const REQUIRED_ENTRIES = [
  { from: "README.md", to: "README.md" },
  { from: "LICENSE", to: "LICENSE" },
  { from: "NOTICE", to: "NOTICE" },
  { from: "SECURITY.md", to: "SECURITY.md" },
  { from: ".env.example", to: ".env.example" },
  { from: "package.json", to: "package.json" },
  { from: "docs", to: "docs" },
  { from: "schemas", to: "schemas" },
  { from: "examples/objectives", to: "examples/objectives" },
  { from: "examples/runs/dry-run.example", to: "examples/runs/dry-run.example" },
  { from: "packages/core/src", to: "packages/core/src" },
  { from: "packages/cli/src", to: "packages/cli/src" },
  { from: "packages/appserver-client/src", to: "packages/appserver-client/src" },
  { from: "packages/ui-autoresearch", to: "packages/ui-autoresearch" },
  { from: "services/orchestrator/src", to: "services/orchestrator/src" },
  { from: "python/pyproject.toml", to: "python/pyproject.toml" },
  { from: "python/autoresearch_utils", to: "python/autoresearch_utils" },
  { from: "python/domain_packs", to: "python/domain_packs" },
  { from: "native/pathguard/CMakeLists.txt", to: "native/pathguard/CMakeLists.txt" },
  { from: "native/pathguard/src", to: "native/pathguard/src" },
  { from: "native/pathguard/tests", to: "native/pathguard/tests" },
  { from: "runtime/arl-codex/README.md", to: "runtime/arl-codex/README.md" },
  { from: "runtime/arl-codex/ARL_PATCHES.md", to: "runtime/arl-codex/ARL_PATCHES.md" },
  { from: "runtime/arl-codex/ARL_PATCHSET.json", to: "runtime/arl-codex/ARL_PATCHSET.json" },
  { from: "runtime/arl-codex/ARL_RUNTIME_METADATA.json", to: "runtime/arl-codex/ARL_RUNTIME_METADATA.json" },
  { from: "runtime/arl-codex/CODEX_UPSTREAM_COMMIT", to: "runtime/arl-codex/CODEX_UPSTREAM_COMMIT" },
  { from: "runtime/arl-codex/codex-rs/core/src/arl.rs", to: "runtime/arl-codex/codex-rs/core/src/arl.rs" },
  { from: "runtime/arl-codex/codex-rs/core/src/arl_tests.rs", to: "runtime/arl-codex/codex-rs/core/src/arl_tests.rs" },
  { from: "runtime/arl-codex/codex-rs/core/src/session/mod.rs", to: "runtime/arl-codex/codex-rs/core/src/session/mod.rs" },
  { from: "runtime/arl-codex/codex-rs/core/src/session/turn.rs", to: "runtime/arl-codex/codex-rs/core/src/session/turn.rs" },
  { from: "runtime/arl-codex/codex-rs/core/src/session/tests.rs", to: "runtime/arl-codex/codex-rs/core/src/session/tests.rs" },
  { from: "runtime/arl-codex/codex-rs/protocol/src/protocol.rs", to: "runtime/arl-codex/codex-rs/protocol/src/protocol.rs" },
  { from: "runtime/arl-codex/codex-rs/rollout/src/policy.rs", to: "runtime/arl-codex/codex-rs/rollout/src/policy.rs" },
  { from: "runtime/arl-codex/codex-rs/rollout-trace/src/protocol_event.rs", to: "runtime/arl-codex/codex-rs/rollout-trace/src/protocol_event.rs" },
  { from: "runtime/arl-codex/codex-rs/exec/src/main.rs", to: "runtime/arl-codex/codex-rs/exec/src/main.rs" },
  { from: "runtime/arl-codex/codex-rs/exec/src/main_tests.rs", to: "runtime/arl-codex/codex-rs/exec/src/main_tests.rs" },
  { from: "runtime/arl-codex/codex-rs/app-server/src/main.rs", to: "runtime/arl-codex/codex-rs/app-server/src/main.rs" },
  { from: "runtime/arl-codex/codex-rs/app-server/src/arl_protocol.rs", to: "runtime/arl-codex/codex-rs/app-server/src/arl_protocol.rs" },
  { from: "runtime/arl-codex/codex-rs/app-server/src/arl_protocol_tests.rs", to: "runtime/arl-codex/codex-rs/app-server/src/arl_protocol_tests.rs" },
  { from: "runtime/arl-codex/codex-rs/app-server/src/message_processor.rs", to: "runtime/arl-codex/codex-rs/app-server/src/message_processor.rs" },
  { from: "runtime/arl-codex/codex-rs/app-server/src/message_processor_tracing_tests.rs", to: "runtime/arl-codex/codex-rs/app-server/src/message_processor_tracing_tests.rs" },
  { from: "upstream/openai-codex.rev", to: "upstream/openai-codex.rev" },
  { from: "scripts/run-all-tests.mjs", to: "scripts/run-all-tests.mjs" },
  { from: "scripts/build-runtime.ps1", to: "scripts/build-runtime.ps1" },
  { from: "scripts/build-native-pathguard.ps1", to: "scripts/build-native-pathguard.ps1" },
  { from: "scripts/package-local-release.mjs", to: "scripts/package-local-release.mjs" },
  { from: "scripts/verify-local-release.mjs", to: "scripts/verify-local-release.mjs" },
  { from: "scripts/sign-local-release.ps1", to: "scripts/sign-local-release.ps1" },
  { from: "scripts/install-local.ps1", to: "scripts/install-local.ps1" },
  { from: "scripts/run-openrouter-smoke.ps1", to: "scripts/run-openrouter-smoke.ps1" }
];

const OPTIONAL_ENTRIES = [
  {
    from: "runtime/arl-codex/shim/target/debug/arl-codex-exec.exe",
    to: "runtime/arl-codex/bin/arl-codex-exec.exe"
  },
  {
    from: "runtime/arl-codex/shim/target/debug/arl-codexd.exe",
    to: "runtime/arl-codex/bin/arl-codexd.exe"
  },
  {
    from: "native/pathguard/build/Release/arl-pathguard.exe",
    to: "native/pathguard/bin/arl-pathguard.exe"
  }
];

function inside(parent, child) {
  const relative = path.relative(parent, child);
  return relative === "" || (!relative.startsWith("..") && !path.isAbsolute(relative));
}

function assertSafeReleaseRoot(outRoot, releaseRoot) {
  if (!inside(outRoot, releaseRoot)) {
    throw new Error(`release root escapes output root: ${releaseRoot}`);
  }
  if (!path.basename(releaseRoot).startsWith("autoresearch-lab-")) {
    throw new Error(`refusing to clean non-release directory: ${releaseRoot}`);
  }
}

function releaseDirName(version) {
  return `autoresearch-lab-${version}`;
}

async function entryStatus(repoRoot, entry, optional) {
  const source = path.join(repoRoot, entry.from);
  return {
    ...entry,
    optional,
    source,
    present: await pathExists(source)
  };
}

async function copyEntry(repoRoot, releaseRoot, entry) {
  const source = path.join(repoRoot, entry.from);
  const target = path.join(releaseRoot, entry.to);
  await ensureDir(path.dirname(target));
  await cp(source, target, {
    recursive: true,
    filter: (sourcePath) => {
      const base = path.basename(sourcePath);
      return base !== "__pycache__" && !base.endsWith(".pyc");
    }
  });
}

async function writeLaunchers(releaseRoot) {
  const arlCmd = [
    "@echo off",
    "setlocal",
    "node \"%~dp0..\\packages\\cli\\src\\arl.mjs\" %*"
  ].join("\r\n");
  await writeText(path.join(releaseRoot, "bin", "arl.cmd"), `${arlCmd}\r\n`);

  const dashboardCmd = [
    "@echo off",
    "setlocal",
    "node \"%~dp0..\\packages\\cli\\src\\arl.mjs\" dashboard dev"
  ].join("\r\n");
  await writeText(path.join(releaseRoot, "bin", "arl-dashboard.cmd"), `${dashboardCmd}\r\n`);
}

async function writeInstallDoc(releaseRoot) {
  const install = `# Autoresearch Lab Local Install

This package is a local Windows-first development release.

## Run from the package

\`\`\`powershell
.\\bin\\arl.cmd doctor
.\\bin\\arl.cmd run --dry-run .\\examples\\objectives\\code-bugfix.yaml
.\\bin\\arl.cmd dashboard dev
\`\`\`

## Install to a local folder

\`\`\`powershell
powershell -ExecutionPolicy Bypass -File .\\scripts\\install-local.ps1 -SourceRoot . -InstallRoot "$env:LOCALAPPDATA\\AutoresearchLab"
\`\`\`

The installer copies this package and creates command shims. It does not reinstall Rust, Node, Python, or Codex.
`;
  await writeText(path.join(releaseRoot, "INSTALL.md"), install);
}

async function writeVerifyScript(releaseRoot) {
  const verify = [
    "param(",
    "  [string]$ReleaseRoot = \".\"",
    ")",
    "$ErrorActionPreference = \"Stop\"",
    "$resolvedReleaseRoot = (Resolve-Path -LiteralPath $ReleaseRoot).Path",
    "$verifier = Join-Path $resolvedReleaseRoot \"scripts\\verify-local-release.mjs\"",
    "node $verifier --root $resolvedReleaseRoot"
  ].join("\r\n");
  await writeText(path.join(releaseRoot, "VERIFY_RELEASE.ps1"), `${verify}\r\n`);
}

async function writeUpdateChannelManifest(releaseRoot, version) {
  const manifest = {
    name: "autoresearch-lab",
    channel: "dev",
    current_version: version,
    latest_version: version,
    generated_at: new Date().toISOString(),
    update_policy: {
      mode: "manifest_only",
      automatic_downloads: false,
      automatic_installs: false
    },
    artifacts: [
      {
        platform: "windows",
        kind: "local_package",
        version,
        path: ".",
        verifier: "VERIFY_RELEASE.ps1",
        manifest: "RELEASE_MANIFEST.json"
      }
    ]
  };
  await writeJson(path.join(releaseRoot, "UPDATE_CHANNEL.json"), manifest);
  return manifest;
}

function signingTargets({ includeBinaries = false } = {}) {
  const targets = ["VERIFY_RELEASE.ps1", "scripts/install-local.ps1"];
  if (includeBinaries) {
    targets.push(
      "runtime/arl-codex/bin/arl-codex-exec.exe",
      "runtime/arl-codex/bin/arl-codexd.exe",
      "native/pathguard/bin/arl-pathguard.exe"
    );
  }
  return targets;
}

async function writeUnsignedSigningStatus(releaseRoot, options = {}) {
  const status = {
    status: "unsigned",
    signed: false,
    reason: "no code-signing certificate was provided at package time",
    generated_at: new Date().toISOString(),
    targets: []
  };
  for (const relative of signingTargets(options)) {
    const file = path.join(releaseRoot, relative);
    status.targets.push({
      path: relative,
      present: await pathExists(file),
      status: "unsigned"
    });
  }
  await writeJson(path.join(releaseRoot, "SIGNING_STATUS.json"), status);
  return status;
}

async function signReleasePackage(releaseRoot, signing = {}) {
  const script = path.join(releaseRoot, "scripts", "sign-local-release.ps1");
  if (!(await pathExists(script))) {
    throw new Error("signing script missing from release package");
  }
  const args = [
    "-NoProfile",
    "-ExecutionPolicy",
    "Bypass",
    "-File",
    script,
    "-ReleaseRoot",
    releaseRoot,
    "-CertThumbprint",
    signing.certThumbprint
  ];
  if (signing.timestampServer) args.push("-TimestampServer", signing.timestampServer);
  if (signing.includeBinaries) args.push("-IncludeBinaries");
  const result = spawnSync("powershell", args, { encoding: "utf8" });
  if (result.status !== 0) {
    throw new Error(
      [
        "release signing failed",
        result.stdout?.trim(),
        result.stderr?.trim()
      ].filter(Boolean).join("\n")
    );
  }
  return readJson(path.join(releaseRoot, "SIGNING_STATUS.json"));
}

async function writeReleaseManifest({ repoRoot, releaseRoot, version, copied, missingOptional }) {
  const files = await walkFiles(releaseRoot);
  const hashes = {};
  for (const file of files) {
    const relative = path.relative(releaseRoot, file).replaceAll("\\", "/");
    if (relative === "RELEASE_MANIFEST.json" || relative === "RELEASE_CHECKSUMS.txt") continue;
    hashes[relative] = await sha256File(file);
  }
  const checksumLines = Object.keys(hashes)
    .sort()
    .map((relative) => `${hashes[relative]}  ${relative}`)
    .join("\n");
  await writeText(path.join(releaseRoot, "RELEASE_CHECKSUMS.txt"), `${checksumLines}\n`);
  hashes["RELEASE_CHECKSUMS.txt"] = await sha256File(path.join(releaseRoot, "RELEASE_CHECKSUMS.txt"));
  const manifest = {
    name: "autoresearch-lab",
    version,
    created_at: new Date().toISOString(),
    source_root: repoRoot,
    copied,
    missing_optional: missingOptional,
    files: Object.keys(hashes).sort(),
    hashes
  };
  await writeJson(path.join(releaseRoot, "RELEASE_MANIFEST.json"), manifest);
  return manifest;
}

export async function verifyLocalReleasePackage({ releaseRoot } = {}) {
  const root = path.resolve(releaseRoot ?? process.cwd());
  const manifestPath = path.join(root, "RELEASE_MANIFEST.json");
  if (!(await pathExists(manifestPath))) {
    return { valid: false, errors: ["RELEASE_MANIFEST.json missing"], checked_files: 0 };
  }
  const manifest = await readJson(manifestPath);
  const errors = [];
  for (const relative of manifest.files ?? []) {
    const file = path.join(root, relative);
    if (!inside(root, file)) {
      errors.push(`${relative} escapes release root`);
      continue;
    }
    if (!(await pathExists(file))) {
      errors.push(`${relative} missing`);
      continue;
    }
    const expected = manifest.hashes?.[relative];
    if (!expected) {
      errors.push(`${relative} missing hash`);
      continue;
    }
    const actual = await sha256File(file);
    if (actual !== expected) errors.push(`${relative} hash mismatch`);
  }
  const checksumsPath = path.join(root, "RELEASE_CHECKSUMS.txt");
  if (!(await pathExists(checksumsPath))) {
    errors.push("RELEASE_CHECKSUMS.txt missing");
  }
  const signingPath = path.join(root, "SIGNING_STATUS.json");
  const signing = await pathExists(signingPath)
    ? await readJson(signingPath)
    : { status: "missing", signed: false, reason: "SIGNING_STATUS.json missing" };
  return {
    valid: errors.length === 0,
    errors,
    checked_files: (manifest.files ?? []).length,
    manifest,
    signing
  };
}

export async function planLocalReleasePackage({ repoRoot, outRoot } = {}) {
  const root = path.resolve(repoRoot ?? process.cwd());
  const packageJson = await readJson(path.join(root, "package.json"));
  const version = packageJson.version;
  const outputRoot = path.resolve(outRoot ?? path.join(root, "dist"));
  const releaseRoot = path.join(outputRoot, releaseDirName(version));
  const required = [];
  const optional = [];
  for (const entry of REQUIRED_ENTRIES) {
    required.push(await entryStatus(root, entry, false));
  }
  for (const entry of OPTIONAL_ENTRIES) {
    optional.push(await entryStatus(root, entry, true));
  }
  return {
    version,
    output_root: outputRoot,
    release_root: releaseRoot,
    required,
    optional,
    generated: ["bin/arl.cmd", "bin/arl-dashboard.cmd", "INSTALL.md", "VERIFY_RELEASE.ps1", "SIGNING_STATUS.json", "UPDATE_CHANNEL.json", "RELEASE_CHECKSUMS.txt", "RELEASE_MANIFEST.json"]
  };
}

export async function createLocalReleasePackage({ repoRoot, outRoot, clean = true, signing = null } = {}) {
  const root = path.resolve(repoRoot ?? process.cwd());
  const plan = await planLocalReleasePackage({ repoRoot, outRoot });
  assertSafeReleaseRoot(plan.output_root, plan.release_root);

  const missingRequired = plan.required.filter((entry) => !entry.present).map((entry) => entry.from);
  if (missingRequired.length > 0) {
    throw new Error(`missing required release inputs: ${missingRequired.join(", ")}`);
  }

  if (clean) {
    await rm(plan.release_root, { recursive: true, force: true });
  }
  await ensureDir(plan.release_root);

  const copied = [];
  for (const entry of plan.required) {
    await copyEntry(root, plan.release_root, entry);
    copied.push(entry.to);
  }
  const missingOptional = [];
  for (const entry of plan.optional) {
    if (!entry.present) {
      missingOptional.push(entry.from);
      continue;
    }
    await copyEntry(root, plan.release_root, entry);
    copied.push(entry.to);
  }

  await writeLaunchers(plan.release_root);
  copied.push("bin/arl.cmd", "bin/arl-dashboard.cmd");
  await writeInstallDoc(plan.release_root);
  copied.push("INSTALL.md");
  await writeVerifyScript(plan.release_root);
  copied.push("VERIFY_RELEASE.ps1");
  await writeUpdateChannelManifest(plan.release_root, plan.version);
  copied.push("UPDATE_CHANNEL.json");
  let signingStatus;
  if (signing?.certThumbprint) {
    signingStatus = await signReleasePackage(plan.release_root, signing);
  } else {
    signingStatus = await writeUnsignedSigningStatus(plan.release_root, {
      includeBinaries: signing?.includeBinaries
    });
  }
  copied.push("SIGNING_STATUS.json");
  const manifest = await writeReleaseManifest({
    repoRoot: root,
    releaseRoot: plan.release_root,
    version: plan.version,
    copied: copied.sort(),
    missingOptional
  });
  return {
    ...plan,
    copied: copied.sort(),
    missing_optional: missingOptional,
    signing: signingStatus,
    manifest
  };
}
