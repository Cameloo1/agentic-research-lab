import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import {
  createLocalReleasePackage,
  pathExists,
  planLocalReleasePackage,
  readJson,
  verifyLocalReleasePackage
} from "../packages/core/src/index.mjs";

const repoRoot = process.cwd();

test("local release package creates launchers, install docs, and manifest", async () => {
  const tmp = await mkdtemp(path.join(os.tmpdir(), "arl-release-"));
  try {
    const plan = await planLocalReleasePackage({ repoRoot, outRoot: tmp });
    assert.equal(plan.generated.includes("bin/arl.cmd"), true);
    assert.equal(plan.required.every((entry) => entry.present), true);

    const result = await createLocalReleasePackage({ repoRoot, outRoot: tmp });
    assert.equal(await pathExists(path.join(result.release_root, "bin", "arl.cmd")), true);
    assert.equal(await pathExists(path.join(result.release_root, "bin", "arl-dashboard.cmd")), true);
    assert.equal(await pathExists(path.join(result.release_root, "INSTALL.md")), true);
    assert.equal(await pathExists(path.join(result.release_root, "VERIFY_RELEASE.ps1")), true);
    assert.equal(await pathExists(path.join(result.release_root, "SIGNING_STATUS.json")), true);
    assert.equal(await pathExists(path.join(result.release_root, "UPDATE_CHANNEL.json")), true);
    assert.equal(await pathExists(path.join(result.release_root, ".env.example")), true);
    assert.equal(await pathExists(path.join(result.release_root, "scripts", "sign-local-release.ps1")), true);
    assert.equal(await pathExists(path.join(result.release_root, "scripts", "run-openrouter-smoke.ps1")), true);
    assert.equal(await pathExists(path.join(result.release_root, "RELEASE_CHECKSUMS.txt")), true);
    assert.equal(await pathExists(path.join(result.release_root, "python", "pyproject.toml")), true);
    assert.equal(await pathExists(path.join(result.release_root, "runtime", "arl-codex", "ARL_RUNTIME_METADATA.json")), true);
    assert.equal(await pathExists(path.join(result.release_root, "runtime", "arl-codex", "codex-rs", "core", "src", "arl.rs")), true);
    assert.equal(await pathExists(path.join(result.release_root, "runtime", "arl-codex", "codex-rs", "core", "src", "session", "mod.rs")), true);
    assert.equal(await pathExists(path.join(result.release_root, "runtime", "arl-codex", "codex-rs", "protocol", "src", "protocol.rs")), true);
    assert.equal(await pathExists(path.join(result.release_root, "runtime", "arl-codex", "codex-rs", "exec", "src", "main.rs")), true);
    assert.equal(await pathExists(path.join(result.release_root, "runtime", "arl-codex", "codex-rs", "app-server", "src", "main.rs")), true);
    assert.equal(await pathExists(path.join(result.release_root, "runtime", "arl-codex", "codex-rs", "app-server", "src", "arl_protocol.rs")), true);
    assert.equal(await pathExists(path.join(result.release_root, "runtime", "arl-codex", "codex-rs", "app-server", "src", "message_processor.rs")), true);

    const manifest = await readJson(path.join(result.release_root, "RELEASE_MANIFEST.json"));
    assert.equal(manifest.name, "autoresearch-lab");
    assert.equal(manifest.files.includes("bin/arl.cmd"), true);
    assert.equal(manifest.files.includes("INSTALL.md"), true);
    assert.equal(manifest.files.includes("VERIFY_RELEASE.ps1"), true);
    assert.equal(manifest.files.includes("SIGNING_STATUS.json"), true);
    assert.equal(manifest.files.includes("UPDATE_CHANNEL.json"), true);
    assert.equal(manifest.files.includes(".env.example"), true);
    assert.equal(manifest.files.includes("scripts/sign-local-release.ps1"), true);
    assert.equal(manifest.files.includes("scripts/run-openrouter-smoke.ps1"), true);
    assert.equal(manifest.files.includes("RELEASE_CHECKSUMS.txt"), true);
    assert.equal(manifest.files.includes("python/pyproject.toml"), true);
    assert.equal(manifest.files.includes("runtime/arl-codex/codex-rs/core/src/arl.rs"), true);
    assert.equal(manifest.files.includes("runtime/arl-codex/codex-rs/core/src/session/mod.rs"), true);
    assert.equal(manifest.files.includes("runtime/arl-codex/codex-rs/protocol/src/protocol.rs"), true);
    assert.equal(manifest.files.includes("runtime/arl-codex/codex-rs/exec/src/main.rs"), true);
    assert.equal(manifest.files.includes("runtime/arl-codex/codex-rs/app-server/src/main.rs"), true);
    assert.equal(manifest.files.includes("runtime/arl-codex/codex-rs/app-server/src/arl_protocol.rs"), true);
    assert.equal(manifest.files.includes("runtime/arl-codex/codex-rs/app-server/src/message_processor.rs"), true);
    assert.equal(manifest.files.some((file) => file.includes("__pycache__") || file.endsWith(".pyc")), false);
    assert.equal(manifest.files.some((file) => file.startsWith("native/pathguard/build/")), false);
    if (manifest.missing_optional.includes("native/pathguard/build/Release/arl-pathguard.exe") === false) {
      assert.equal(manifest.files.includes("native/pathguard/bin/arl-pathguard.exe"), true);
    }
    const verification = await verifyLocalReleasePackage({ releaseRoot: result.release_root });
    assert.equal(verification.valid, true, verification.errors.join(", "));
    assert.equal(verification.signing.status, "unsigned");
    assert.equal(verification.signing.signed, false);
    assert.equal(
      verification.signing.targets.some((target) => target.path === "scripts/install-local.ps1"),
      true
    );
    const updateChannel = await readJson(path.join(result.release_root, "UPDATE_CHANNEL.json"));
    assert.equal(updateChannel.latest_version, "0.1.0");
    assert.equal(updateChannel.update_policy.automatic_installs, false);
    const packageJson = await readJson(path.join(result.release_root, "package.json"));
    assert.equal(packageJson.bin.arl, "./packages/cli/src/arl.mjs");

    const scriptResult = spawnSync(process.execPath, [
      path.join(repoRoot, "scripts", "verify-local-release.mjs"),
      "--root",
      result.release_root
    ], { encoding: "utf8" });
    assert.equal(scriptResult.status, 0, scriptResult.stderr);
    assert.match(scriptResult.stdout, /valid=true/);

    const installRoot = path.join(tmp, "AutoresearchLab");
    const install = spawnSync("powershell", [
      "-ExecutionPolicy",
      "Bypass",
      "-File",
      path.join(result.release_root, "scripts", "install-local.ps1"),
      "-SourceRoot",
      result.release_root,
      "-InstallRoot",
      installRoot,
      "-Force"
    ], { encoding: "utf8" });
    assert.equal(install.status, 0, install.stderr);

    const doctor = spawnSync("cmd.exe", ["/c", path.join(installRoot, "bin", "arl.cmd"), "doctor"], {
      cwd: installRoot,
      encoding: "utf8"
    });
    assert.equal(doctor.status, 0, doctor.stderr);
    assert.match(doctor.stdout, /ok arl_codexd_binary/);

    const dryRun = spawnSync("cmd.exe", [
      "/c",
      path.join(installRoot, "bin", "arl.cmd"),
      "run",
      "--dry-run",
      ".\\examples\\objectives\\code-bugfix.yaml"
    ], {
      cwd: installRoot,
      encoding: "utf8"
    });
    assert.equal(dryRun.status, 0, dryRun.stderr);
    assert.match(dryRun.stdout, /evidence_health=healthy/);

    const updateCheck = spawnSync("cmd.exe", [
      "/c",
      path.join(installRoot, "bin", "arl.cmd"),
      "release",
      "update-check"
    ], {
      cwd: installRoot,
      encoding: "utf8"
    });
    assert.equal(updateCheck.status, 0, updateCheck.stderr);
    assert.match(updateCheck.stdout, /status=current/);
    assert.match(updateCheck.stdout, /update_available=false/);

    const packagedSmokeRefusal = spawnSync("powershell", [
      "-NoProfile",
      "-ExecutionPolicy",
      "Bypass",
      "-File",
      path.join(installRoot, "scripts", "run-openrouter-smoke.ps1")
    ], {
      cwd: os.tmpdir(),
      input: "no\n",
      encoding: "utf8"
    });
    const smokeOutput = `${packagedSmokeRefusal.stdout}\n${packagedSmokeRefusal.stderr}`;
    assert.notEqual(packagedSmokeRefusal.status, 0);
    assert.match(smokeOutput, /Release root:/);
    assert.match(smokeOutput, /Approval text did not match exactly/);
    assert.doesNotMatch(smokeOutput, /run_id=/);
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
});

test("OpenRouter smoke helper refuses mismatched approval text", () => {
  const result = spawnSync("powershell", [
    "-NoProfile",
    "-ExecutionPolicy",
    "Bypass",
    "-File",
    path.join(repoRoot, "scripts", "run-openrouter-smoke.ps1")
  ], {
    cwd: os.tmpdir(),
    input: "no\n",
    encoding: "utf8"
  });
  const output = `${result.stdout}\n${result.stderr}`;
  assert.notEqual(result.status, 0);
  assert.match(output, /Release root:/);
  assert.match(output, /Approval text did not match exactly/);
  assert.doesNotMatch(output, /run_id=/);
});
