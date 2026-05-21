import path from "node:path";
import { pathExists, readJson } from "../fs-utils.mjs";

function versionParts(version) {
  return String(version ?? "")
    .split(/[.-]/)
    .map((part) => Number.parseInt(part, 10))
    .map((part) => (Number.isFinite(part) ? part : 0));
}

export function compareVersions(left, right) {
  const leftParts = versionParts(left);
  const rightParts = versionParts(right);
  const width = Math.max(leftParts.length, rightParts.length);
  for (let index = 0; index < width; index += 1) {
    const leftPart = leftParts[index] ?? 0;
    const rightPart = rightParts[index] ?? 0;
    if (leftPart > rightPart) return 1;
    if (leftPart < rightPart) return -1;
  }
  return 0;
}

function isUrl(source) {
  return /^https?:\/\//i.test(String(source ?? ""));
}

async function loadManifest(source, { fetchImpl = globalThis.fetch } = {}) {
  if (isUrl(source)) {
    if (typeof fetchImpl !== "function") {
      throw new Error("fetch is unavailable for update manifest URL");
    }
    const response = await fetchImpl(source);
    if (!response.ok) {
      throw new Error(`update manifest request failed: ${response.status}`);
    }
    return response.json();
  }
  return readJson(source);
}

async function resolveCurrentVersion(repoRoot, explicitVersion) {
  if (explicitVersion) return explicitVersion;
  const packagePath = path.join(repoRoot, "package.json");
  if (!(await pathExists(packagePath))) return null;
  const packageJson = await readJson(packagePath);
  return packageJson.version ?? null;
}

export async function checkForUpdates({
  repoRoot,
  manifestSource,
  currentVersion,
  fetchImpl
} = {}) {
  const root = path.resolve(repoRoot ?? process.cwd());
  const resolvedCurrent = await resolveCurrentVersion(root, currentVersion);
  if (!resolvedCurrent) {
    return {
      status: "unknown",
      update_available: false,
      reason: "current version is unknown",
      source,
      current_version: null,
      latest_version: null,
      channel: null,
      artifact: null
    };
  }

  let source = manifestSource
    ? (isUrl(manifestSource) ? manifestSource : path.resolve(root, manifestSource))
    : path.join(root, "UPDATE_CHANNEL.json");
  if (!manifestSource && !(await pathExists(source))) {
    const packagedManifest = path.join(
      root,
      "dist",
      `autoresearch-lab-${resolvedCurrent}`,
      "UPDATE_CHANNEL.json"
    );
    if (await pathExists(packagedManifest)) source = packagedManifest;
  }

  if (!isUrl(source) && !(await pathExists(source))) {
    return {
      status: "unknown",
      update_available: false,
      reason: "update manifest missing",
      source,
      current_version: resolvedCurrent,
      latest_version: null,
      channel: null,
      artifact: null
    };
  }

  const manifest = await loadManifest(source, { fetchImpl });
  const latestVersion = manifest.latest_version ?? manifest.current_version ?? manifest.version ?? null;
  if (!latestVersion) {
    return {
      status: "unknown",
      update_available: false,
      reason: "update manifest has no latest_version",
      source,
      current_version: resolvedCurrent,
      latest_version: null,
      channel: manifest.channel ?? null,
      artifact: null
    };
  }

  const comparison = compareVersions(resolvedCurrent, latestVersion);
  const updateAvailable = comparison < 0;
  return {
    status: updateAvailable ? "update_available" : "current",
    update_available: updateAvailable,
    reason: updateAvailable ? "newer version listed in update manifest" : null,
    source,
    current_version: resolvedCurrent,
    latest_version: latestVersion,
    channel: manifest.channel ?? null,
    artifact: Array.isArray(manifest.artifacts) ? manifest.artifacts[0] ?? null : null,
    manifest
  };
}
