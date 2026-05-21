import path from "node:path";
import { pathExists } from "./fs-utils.mjs";

export function runtimeBinaryCandidates(repoRoot, binaryName) {
  const exe = process.platform === "win32" ? ".exe" : "";
  const name = `${binaryName}${exe}`;
  return [
    path.join(repoRoot, "runtime", "arl-codex", "shim", "target", "debug", name),
    path.join(repoRoot, "runtime", "arl-codex", "bin", name)
  ];
}

export async function locateRuntimeBinary(repoRoot, binaryName) {
  const candidates = runtimeBinaryCandidates(repoRoot, binaryName);
  for (const candidate of candidates) {
    if (await pathExists(candidate)) return candidate;
  }
  return null;
}
