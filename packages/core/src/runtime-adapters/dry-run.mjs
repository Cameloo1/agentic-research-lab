import { RuntimeAdapter, RUNTIME_KINDS } from "./interface.mjs";
import { createDryRunFolder } from "../run-ledger/index.mjs";

export class DryRunRuntimeAdapter extends RuntimeAdapter {
  constructor() {
    super(RUNTIME_KINDS.dryRun);
  }

  async run({ objective, objectiveRaw, repoRoot, runId }) {
    return createDryRunFolder({ objective, objectiveRaw, repoRoot, runId });
  }
}

