#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import path from "node:path";

const commands = [
  {
    command: "cargo",
    args: ["test"],
    cwd: path.join(process.cwd(), "runtime", "arl-codex", "shim"),
    rust: true
  },
  {
    command: "cargo",
    args: ["build", "--bins"],
    cwd: path.join(process.cwd(), "runtime", "arl-codex", "shim"),
    rust: true
  },
  {
    command: "cargo",
    args: ["test", "-p", "codex-core", "arl_", "--lib"],
    cwd: path.join(process.cwd(), "runtime", "arl-codex", "codex-rs"),
    rust: true
  },
  {
    command: "cargo",
    args: ["test", "-p", "codex-exec", "arl_", "--bin", "arl-codex-exec"],
    cwd: path.join(process.cwd(), "runtime", "arl-codex", "codex-rs"),
    rust: true
  },
  {
    command: "cargo",
    args: ["test", "-p", "codex-app-server", "arl_", "--lib"],
    cwd: path.join(process.cwd(), "runtime", "arl-codex", "codex-rs"),
    rust: true
  },
  {
    command: "cargo",
    args: ["test", "-p", "codex-app-server", "arl_", "--bin", "arl-codexd"],
    cwd: path.join(process.cwd(), "runtime", "arl-codex", "codex-rs"),
    rust: true
  },
  {
    command: "powershell",
    args: ["-ExecutionPolicy", "Bypass", "-File", "./scripts/build-native-pathguard.ps1"],
    cwd: process.cwd()
  },
  { command: "node", args: ["--test", "./tests/*.test.mjs"], cwd: process.cwd() },
  { command: "node", args: ["./scripts/run-python-tests.mjs"], cwd: process.cwd() }
];

for (const item of commands) {
  const env = { ...process.env };
  if (item.rust) {
    const cargoBin = path.join(env.USERPROFILE ?? "", ".cargo", "bin");
    env.Path = `${cargoBin};${env.Path ?? ""}`;
    env.PATH = env.Path;
    env.RUSTUP_TOOLCHAIN = "stable-x86_64-pc-windows-msvc";
  }
  const result = spawnSync(item.command, item.args, {
    cwd: item.cwd,
    env,
    stdio: "inherit"
  });
  if (result.status !== 0) {
    process.exit(result.status ?? 1);
  }
}

console.log("all local Autoresearch tests passed");
