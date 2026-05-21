import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import { checkForUpdates, compareVersions, writeJson } from "../packages/core/src/index.mjs";

const repoRoot = process.cwd();

test("update checker compares versions conservatively", () => {
  assert.equal(compareVersions("0.1.0", "0.1.1"), -1);
  assert.equal(compareVersions("0.2.0", "0.1.9"), 1);
  assert.equal(compareVersions("1.0.0", "1.0"), 0);
});

test("update checker reports local manifest updates without installing", async () => {
  const tmp = await mkdtemp(path.join(os.tmpdir(), "arl-update-"));
  try {
    const manifestPath = path.join(tmp, "UPDATE_CHANNEL.json");
    await writeJson(manifestPath, {
      name: "autoresearch-lab",
      channel: "dev",
      latest_version: "0.2.0",
      artifacts: [{ platform: "windows", kind: "local_package", verifier: "VERIFY_RELEASE.ps1" }]
    });

    const result = await checkForUpdates({
      repoRoot: tmp,
      manifestSource: manifestPath,
      currentVersion: "0.1.0"
    });
    assert.equal(result.status, "update_available");
    assert.equal(result.update_available, true);
    assert.equal(result.latest_version, "0.2.0");
    assert.equal(result.artifact.verifier, "VERIFY_RELEASE.ps1");
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
});

test("arl release update-check prints stable status lines", async () => {
  const tmp = await mkdtemp(path.join(os.tmpdir(), "arl-update-cli-"));
  try {
    const manifestPath = path.join(tmp, "channel.json");
    await writeJson(manifestPath, {
      name: "autoresearch-lab",
      channel: "dev",
      latest_version: "0.1.0",
      artifacts: [{ platform: "windows", kind: "local_package", verifier: "VERIFY_RELEASE.ps1" }]
    });

    const cli = path.join(repoRoot, "packages", "cli", "src", "arl.mjs");
    const result = spawnSync(process.execPath, [
      cli,
      "release",
      "update-check",
      "--manifest",
      manifestPath,
      "--current-version",
      "0.1.0"
    ], { cwd: repoRoot, encoding: "utf8" });

    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /status=current/);
    assert.match(result.stdout, /update_available=false/);
    assert.match(result.stdout, /current_version=0\.1\.0/);
    assert.match(result.stdout, /latest_version=0\.1\.0/);
    assert.match(result.stdout, /verifier=VERIFY_RELEASE\.ps1/);
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
});
