#!/usr/bin/env node
import path from "node:path";
import { createLocalReleasePackage, planLocalReleasePackage, verifyLocalReleasePackage } from "../packages/core/src/index.mjs";

function usage() {
  return `package-local-release options:
  --out <dir>     Output root. Default: ./dist
  --dry-run       Print package plan without writing files
  --verify        Verify hashes after packaging
  --sign-thumbprint <thumbprint>
                  Authenticode-sign installer scripts with a CurrentUser code-signing certificate
  --timestamp-server <url>
                  Timestamp server for Authenticode signing
  --sign-include-binaries
                  Also sign bundled .exe files when present
  --json          Print JSON instead of a short summary`;
}

function parseArgs(argv) {
  const parsed = {
    outRoot: null,
    dryRun: false,
    json: false,
    verify: false,
    signing: null
  };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === "--out") {
      parsed.outRoot = argv[index + 1];
      index += 1;
    } else if (arg === "--dry-run") {
      parsed.dryRun = true;
    } else if (arg === "--verify") {
      parsed.verify = true;
    } else if (arg === "--sign-thumbprint") {
      parsed.signing ??= {};
      parsed.signing.certThumbprint = argv[index + 1];
      index += 1;
    } else if (arg === "--timestamp-server") {
      parsed.signing ??= {};
      parsed.signing.timestampServer = argv[index + 1];
      index += 1;
    } else if (arg === "--sign-include-binaries") {
      parsed.signing ??= {};
      parsed.signing.includeBinaries = true;
    } else if (arg === "--json") {
      parsed.json = true;
    } else if (arg === "--help" || arg === "-h") {
      parsed.help = true;
    } else {
      throw new Error(`unknown argument: ${arg}`);
    }
  }
  return parsed;
}

function summarizePlan(plan) {
  const missingRequired = plan.required.filter((entry) => !entry.present).map((entry) => entry.from);
  const missingOptional = plan.optional.filter((entry) => !entry.present).map((entry) => entry.from);
  return [
    `version=${plan.version}`,
    `release_root=${path.relative(process.cwd(), plan.release_root) || "."}`,
    `required_inputs=${plan.required.length}`,
    `missing_required=${missingRequired.length === 0 ? "none" : missingRequired.join(",")}`,
    `missing_optional=${missingOptional.length === 0 ? "none" : missingOptional.join(",")}`
  ].join("\n");
}

function summarizeResult(result) {
  const lines = [
    `release_root=${path.relative(process.cwd(), result.release_root) || "."}`,
    `files=${result.manifest.files.length}`,
    `missing_optional=${result.missing_optional.length === 0 ? "none" : result.missing_optional.join(",")}`,
    "status=packaged"
  ];
  if (result.verification) {
    lines.push(`verified=${result.verification.valid}`);
    lines.push(`checked_files=${result.verification.checked_files}`);
  }
  if (result.signing) {
    lines.push(`signing=${result.signing.status}`);
  }
  return lines.join("\n");
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    console.log(usage());
    return;
  }
  const repoRoot = process.cwd();
  const outRoot = args.outRoot ? path.resolve(args.outRoot) : undefined;
  if (args.dryRun) {
    const plan = await planLocalReleasePackage({ repoRoot, outRoot });
    console.log(args.json ? JSON.stringify(plan, null, 2) : summarizePlan(plan));
    return;
  }
  const result = await createLocalReleasePackage({ repoRoot, outRoot, signing: args.signing });
  if (args.verify) {
    result.verification = await verifyLocalReleasePackage({ releaseRoot: result.release_root });
  }
  console.log(args.json ? JSON.stringify(result, null, 2) : summarizeResult(result));
  if (result.verification && !result.verification.valid) process.exit(1);
}

main().catch((error) => {
  console.error(error.stack ?? error.message);
  process.exit(1);
});
