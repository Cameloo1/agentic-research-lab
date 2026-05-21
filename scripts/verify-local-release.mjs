#!/usr/bin/env node
import path from "node:path";
import { verifyLocalReleasePackage } from "../packages/core/src/index.mjs";

function usage() {
  return `verify-local-release options:
  --root <dir>    Release root. Default: current directory
  --json          Print JSON`;
}

function parseArgs(argv) {
  const parsed = { root: process.cwd(), json: false };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === "--root") {
      parsed.root = path.resolve(argv[index + 1]);
      index += 1;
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

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    console.log(usage());
    return;
  }
  const result = await verifyLocalReleasePackage({ releaseRoot: args.root });
  if (args.json) {
    console.log(JSON.stringify(result, null, 2));
  } else {
    console.log(`valid=${result.valid}`);
    console.log(`checked_files=${result.checked_files}`);
    if (result.errors.length > 0) console.log(`errors=${result.errors.join("; ")}`);
  }
  process.exit(result.valid ? 0 : 1);
}

main().catch((error) => {
  console.error(error.stack ?? error.message);
  process.exit(1);
});
