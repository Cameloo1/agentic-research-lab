#!/usr/bin/env node
import { existsSync } from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";

function pythonCandidates() {
  const candidates = [];
  if (process.env.PYTHON) candidates.push({ command: process.env.PYTHON, args: [] });
  candidates.push({ command: "python", args: [] });
  candidates.push({ command: "python3", args: [] });
  if (process.platform === "win32") {
    if (process.env.LOCALAPPDATA) {
      candidates.push({
        command: path.join(process.env.LOCALAPPDATA, "Python", "bin", "python.exe"),
        args: []
      });
    }
    if (process.env.USERPROFILE) {
      candidates.push({
        command: path.join(process.env.USERPROFILE, "AppData", "Local", "Python", "bin", "python.exe"),
        args: []
      });
    }
    candidates.push({ command: "py", args: ["-3"] });
  }
  return candidates;
}

function uniqueCandidates(candidates) {
  const seen = new Set();
  return candidates.filter((candidate) => {
    const key = `${candidate.command}\0${candidate.args.join("\0")}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function commandExists(command) {
  return !path.isAbsolute(command) || existsSync(command);
}

function findPython() {
  for (const candidate of uniqueCandidates(pythonCandidates())) {
    if (!commandExists(candidate.command)) continue;
    const version = spawnSync(candidate.command, [...candidate.args, "--version"], {
      encoding: "utf8",
      windowsHide: true
    });
    if (version.status === 0) return candidate;
  }
  return null;
}

const python = findPython();
if (!python) {
  console.error("Python 3.12+ was not found. Set PYTHON to a Python executable or install Python before running Python tests.");
  process.exit(1);
}

const result = spawnSync(
  python.command,
  [...python.args, "-m", "unittest", "discover", "-s", "python", "-p", "test_*.py"],
  {
    cwd: process.cwd(),
    stdio: "inherit",
    windowsHide: true
  }
);

process.exit(result.status ?? 1);
