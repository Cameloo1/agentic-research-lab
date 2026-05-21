import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import { spawnSync } from "node:child_process";

const repoRoot = process.cwd();
const exe = process.platform === "win32" ? ".exe" : "";
const targetRoot = path.join(repoRoot, "runtime", "arl-codex", "shim", "target", "debug");

test("arl-codex-exec binary exposes ARL runtime metadata", () => {
  const bin = path.join(targetRoot, `arl-codex-exec${exe}`);
  const result = spawnSync(bin, ["--arl-runtime-info"], { encoding: "utf8" });
  assert.equal(result.status, 0, result.stderr);
  const info = JSON.parse(result.stdout);
  assert.equal(info.runtime_name, "arl-codex");
  assert.equal(info.upstream_codex_commit, "163eac9306e86b38c5ab3986eefd5fd3be616b06");
  assert.equal(info.dangerous_modes_blocked_by_default, true);
});

test("arl-codex-exec blocks dangerous sandbox modes before delegation", () => {
  const bin = path.join(targetRoot, `arl-codex-exec${exe}`);
  const result = spawnSync(bin, ["exec", "--sandbox", "danger-full-access"], { encoding: "utf8" });
  assert.equal(result.status, 64);
  assert.match(result.stderr, /blocked by ARL policy/);
});

test("arl-codexd handles ARL JSON-RPC extension methods", async () => {
  const bin = path.join(targetRoot, `arl-codexd${exe}`);
  const tmp = await mkdtemp(path.join(os.tmpdir(), "arl-codexd-"));
  try {
    const input = '{"jsonrpc":"2.0","id":1,"method":"arl.runtime.info","params":{}}\n';
    const result = spawnSync(bin, ["--listen", "stdio://", "--arl-run-root", tmp], {
      input,
      encoding: "utf8"
    });
    assert.equal(result.status, 0, result.stderr);
    const response = JSON.parse(result.stdout.trim());
    assert.equal(response.result.runtime_name, "arl-codex");
    assert.equal(response.result.mcp_enabled_by_default, false);
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
});

async function snapshotFile(filePath) {
  try {
    return await readFile(filePath, "utf8");
  } catch {
    return null;
  }
}

async function restoreFile(filePath, snapshot) {
  if (snapshot === null) {
    await rm(filePath, { force: true });
    return;
  }
  await mkdir(path.dirname(filePath), { recursive: true });
  await writeFile(filePath, snapshot, "utf8");
}

test("arl CLI installs and pins the local runtime manifest", async () => {
  const cli = path.join(repoRoot, "packages", "cli", "src", "arl.mjs");
  const installedPath = path.join(repoRoot, ".arl", "runtime", "installed.json");
  const pinnedPath = path.join(repoRoot, ".arl", "runtime", "pinned.json");
  const installedSnapshot = await snapshotFile(installedPath);
  const pinnedSnapshot = await snapshotFile(pinnedPath);
  try {
    const installed = spawnSync(process.execPath, [cli, "runtime", "install", "0.1.0"], { encoding: "utf8" });
    assert.equal(installed.status, 0, installed.stderr);
    assert.match(installed.stdout, /installed_runtime=0\.1\.0/);

    const pinned = spawnSync(process.execPath, [cli, "runtime", "pin", "0.1.0"], { encoding: "utf8" });
    assert.equal(pinned.status, 0, pinned.stderr);
    assert.match(pinned.stdout, /pinned_runtime=0\.1\.0/);

    const versions = spawnSync(process.execPath, [cli, "runtime", "versions"], { encoding: "utf8" });
    assert.equal(versions.status, 0, versions.stderr);
    assert.ok(versions.stdout.includes("bundled_upstream_codex"));
    assert.ok(versions.stdout.includes("pinned_runtime: 0.1.0"));
  } finally {
    await restoreFile(installedPath, installedSnapshot);
    await restoreFile(pinnedPath, pinnedSnapshot);
  }
});

test("ARL patchset inventory maps the eight instruction patch points to tests", async () => {
  const inventory = JSON.parse(await readFile(path.join(repoRoot, "runtime", "arl-codex", "ARL_PATCHSET.json"), "utf8"));
  assert.equal(inventory.patches.length, 8);
  assert.equal(new Set(inventory.patches.map((patch) => patch.id)).size, 8);
  assert.ok(inventory.patches.every((patch) => patch.instruction_label.startsWith("Patch ")));
  assert.ok(inventory.patches.every((patch) => patch.evidence.length > 0));
  assert.ok(inventory.patches.every((patch) => patch.tests.length > 0));

  const cli = path.join(repoRoot, "packages", "cli", "src", "arl.mjs");
  const status = spawnSync(process.execPath, [cli, "codex", "patch-status"], { encoding: "utf8" });
  assert.equal(status.status, 0, status.stderr);
  assert.match(status.stdout, /patches=8/);
  assert.match(status.stdout, /implemented=8/);
});
