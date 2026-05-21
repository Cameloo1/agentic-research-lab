# Evidence Model

Evidence is the truth layer. Claims cannot silently outrun their evidence.

## Claim Statuses

- `supported`
- `partially_supported`
- `contradicted`
- `not_tested`
- `unknown`

## Evidence Types

- `source`
- `command_output`
- `test_result`
- `metric`
- `artifact`
- `log`
- `replication`
- `review`
- `codex_event`
- `codex_item`
- `codex_final_message`
- `unknown_marker`

## Evidence Health

- `healthy`: all claims cite existing evidence and hashes validate
- `needs_review`: partial support, weak evidence, or verifier missing
- `weak`: claims have evidence but strength is weak or incomplete
- `invalid`: missing evidence, bad hashes, contradictions, or unsupported supported-claims

## Runtime Evidence Candidates

Mapped Codex and app-server events can carry an `evidence_candidate` field before promotion into `evidence.json`. Candidate kinds cover the runtime artifact categories named in the product plan:

- `file_change`
- `command_output`
- `test_result`
- `agent_final_message`
- `mcp_tool_call_result`

Candidates are visible in event logs. `refreshRunArtifacts` can promote a candidate into `evidence.json` only when its URI resolves inside the run folder and the artifact exists so a hash can be computed.

Copied native `codex-core` also emits `ArlEvidenceCandidate` protocol events from its central `send_event` path for completed patch file changes, command outputs/test results, successful MCP tool results, and final turn messages. Hash promotion still happens in the Autoresearch run-folder finalization layer, so native candidates remain candidates until a concrete run artifact exists and is hash-verified.
