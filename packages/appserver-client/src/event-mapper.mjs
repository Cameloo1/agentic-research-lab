import { createEvidenceCandidate } from "../../core/src/index.mjs";

export function mapAppServerEvent(message, runId, sequence) {
  const mapped = {
    event_id: `appserver_event_${String(sequence).padStart(6, "0")}`,
    run_id: runId,
    sequence,
    timestamp: new Date().toISOString(),
    type: message.method ? `appserver.${message.method}` : "appserver.message",
    producer: "arl-codexd",
    payload: message
  };
  const evidenceCandidate = createEvidenceCandidate({
    runId,
    sequence,
    producer: mapped.producer,
    event: message
  });
  if (evidenceCandidate) mapped.evidence_candidate = evidenceCandidate;
  return mapped;
}
