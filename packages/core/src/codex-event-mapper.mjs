import { createEvidenceCandidate } from "./evidence/index.mjs";

const EVENT_MAP = {
  "thread.started": "runtime.thread_started",
  "turn.started": "runtime.turn_started",
  "turn.completed": "runtime.turn_completed",
  "turn.failed": "runtime.turn_failed",
  "item.started": "runtime.item_started",
  "item.completed": "runtime.item_completed",
  "item.updated": "runtime.item_updated",
  "error": "runtime.error"
};

function mappedEventType(codexEvent) {
  const itemType = codexEvent.item?.type ?? codexEvent.item_type;
  if (itemType === "command_execution") {
    if (codexEvent.type === "item.started") return "command.started";
    if (codexEvent.type === "item.completed") return "command.completed";
    if (codexEvent.type === "item.updated") return "command.updated";
  }
  return EVENT_MAP[codexEvent.type] ?? "runtime.codex_event";
}

export function mapCodexEvent(codexEvent, runId, sequence) {
  const mapped = {
    event_id: `event_${String(sequence).padStart(6, "0")}`,
    run_id: runId,
    sequence,
    timestamp: new Date().toISOString(),
    type: mappedEventType(codexEvent),
    producer: "codex",
    payload: codexEvent
  };
  const evidenceCandidate = createEvidenceCandidate({
    runId,
    sequence,
    producer: mapped.producer,
    event: codexEvent
  });
  if (evidenceCandidate) mapped.evidence_candidate = evidenceCandidate;
  return mapped;
}

export function parseCodexJsonl(jsonl) {
  return jsonl
    .split(/\r?\n/)
    .filter(Boolean)
    .map((line, index) => {
      try {
        return JSON.parse(line);
      } catch (error) {
        throw new Error(`Invalid Codex JSONL at line ${index + 1}: ${error.message}`);
      }
    });
}
