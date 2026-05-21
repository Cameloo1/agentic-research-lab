use serde::Deserialize;
use serde::Serialize;
use serde_json::Value;

use codex_protocol::protocol::ArlEvidenceCandidateEvent;
use codex_protocol::protocol::EventMsg;
use codex_protocol::protocol::PatchApplyStatus;

pub const ARL_RUNTIME_NAME: &str = "arl-codex";
pub const ARL_PATCHSET: &str = "0.1.0";
pub const ARL_UPSTREAM_CODEX_COMMIT: &str = "163eac9306e86b38c5ab3986eefd5fd3be616b06";
pub const ARL_EVIDENCE_CANDIDATE_CREATED: &str = "evidence.candidate.created";
pub const ARL_CODEX_HOME_ENV: &str = "ARL_CODEX_HOME";
pub const CODEX_HOME_ENV: &str = "CODEX_HOME";

const DANGEROUS_ARGS: &[&str] = &[
    "danger-full-access",
    "--yolo",
    "--dangerously-bypass-approvals-and-sandbox",
];

#[derive(Debug, Clone, Eq, PartialEq, Serialize, Deserialize)]
pub struct ArlRuntimeInfo {
    pub runtime_name: &'static str,
    pub arl_patchset: &'static str,
    pub upstream_codex_commit: &'static str,
    pub dangerous_modes_blocked_by_default: bool,
    pub mcp_enabled_by_default: bool,
}

#[derive(Debug, Clone, Eq, PartialEq, Serialize, Deserialize)]
pub struct ArlRunContext {
    pub run_id: String,
    pub run_root: String,
    pub workspace_root: String,
}

#[derive(Debug, Clone, Eq, PartialEq, Serialize, Deserialize)]
pub struct ArlEventEnvelope {
    pub run_id: String,
    pub sequence: u64,
    pub event_type: String,
    pub producer: String,
    pub payload: Value,
}

#[derive(Debug, Clone, Eq, PartialEq, Serialize, Deserialize)]
pub struct ArlEvidenceCandidate {
    pub evidence_id: String,
    pub evidence_type: String,
    pub uri: String,
    pub producer: String,
    pub summary: String,
    pub hash: Option<String>,
}

pub fn runtime_info() -> ArlRuntimeInfo {
    ArlRuntimeInfo {
        runtime_name: ARL_RUNTIME_NAME,
        arl_patchset: ARL_PATCHSET,
        upstream_codex_commit: ARL_UPSTREAM_CODEX_COMMIT,
        dangerous_modes_blocked_by_default: true,
        mcp_enabled_by_default: false,
    }
}

pub fn is_dangerous_arg(arg: &str) -> bool {
    DANGEROUS_ARGS
        .iter()
        .any(|dangerous| arg.contains(dangerous))
}

pub fn validate_runtime_args<'a>(args: impl IntoIterator<Item = &'a str>) -> Result<(), String> {
    for arg in args {
        if is_dangerous_arg(arg) {
            return Err(format!("{arg} is blocked by ARL policy"));
        }
    }
    Ok(())
}

pub fn codex_home_override_from_arl_env(arl_codex_home: Option<&str>) -> Option<String> {
    arl_codex_home
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .map(ToOwned::to_owned)
}

pub fn apply_arl_codex_home_env() -> Option<String> {
    let value = std::env::var(ARL_CODEX_HOME_ENV).ok();
    let override_value = codex_home_override_from_arl_env(value.as_deref())?;
    // The native ARL binaries call this at process startup before spawning
    // worker threads, so applying the process environment override is scoped
    // and deterministic for downstream Codex config loading.
    unsafe {
        std::env::set_var(CODEX_HOME_ENV, &override_value);
    }
    Some(override_value)
}

pub fn event_envelope(
    run_id: impl Into<String>,
    sequence: u64,
    event_type: impl Into<String>,
    producer: impl Into<String>,
    payload: Value,
) -> ArlEventEnvelope {
    ArlEventEnvelope {
        run_id: run_id.into(),
        sequence,
        event_type: event_type.into(),
        producer: producer.into(),
        payload,
    }
}

pub fn evidence_candidate(
    evidence_id: impl Into<String>,
    evidence_type: impl Into<String>,
    uri: impl Into<String>,
    producer: impl Into<String>,
    summary: impl Into<String>,
    hash: Option<String>,
) -> ArlEvidenceCandidate {
    ArlEvidenceCandidate {
        evidence_id: evidence_id.into(),
        evidence_type: evidence_type.into(),
        uri: uri.into(),
        producer: producer.into(),
        summary: summary.into(),
        hash,
    }
}

pub fn evidence_candidate_event(
    run_id: impl Into<String>,
    sequence: u64,
    candidate: ArlEvidenceCandidate,
) -> Result<ArlEventEnvelope, serde_json::Error> {
    let producer = candidate.producer.clone();
    Ok(event_envelope(
        run_id,
        sequence,
        ARL_EVIDENCE_CANDIDATE_CREATED,
        producer,
        serde_json::to_value(candidate)?,
    ))
}

fn sanitize_id_component(value: &str) -> String {
    let mut sanitized = String::with_capacity(value.len().min(96));
    for ch in value.chars().take(96) {
        if ch.is_ascii_alphanumeric() {
            sanitized.push(ch.to_ascii_lowercase());
        } else if !sanitized.ends_with('_') {
            sanitized.push('_');
        }
    }
    sanitized.trim_matches('_').to_string()
}

fn protocol_candidate(
    evidence_id: impl Into<String>,
    evidence_type: impl Into<String>,
    uri: impl Into<String>,
    producer: impl Into<String>,
    summary: impl Into<String>,
) -> ArlEvidenceCandidateEvent {
    ArlEvidenceCandidateEvent {
        evidence_id: evidence_id.into(),
        evidence_type: evidence_type.into(),
        uri: uri.into(),
        producer: producer.into(),
        summary: summary.into(),
        hash: None,
    }
}

fn command_evidence_type(command: &[String]) -> &'static str {
    let joined = command.join(" ").to_ascii_lowercase();
    if joined.contains(" test")
        || joined.starts_with("test")
        || joined.contains(" pytest")
        || joined.contains(" cargo test")
        || joined.contains(" npm test")
        || joined.contains(" pnpm test")
    {
        "test_result"
    } else {
        "command_output"
    }
}

pub fn evidence_candidates_for_codex_event(msg: &EventMsg) -> Vec<ArlEvidenceCandidateEvent> {
    match msg {
        EventMsg::TurnComplete(event) => event
            .last_agent_message
            .as_ref()
            .filter(|message| !message.trim().is_empty())
            .map(|_| {
                protocol_candidate(
                    format!("evidence_native_final_message_{}", sanitize_id_component(&event.turn_id)),
                    "codex_final_message",
                    format!("native://turn/{}/final-message", event.turn_id),
                    "arl-codex-core",
                    "Native Codex turn completion carried a final agent message.",
                )
            })
            .into_iter()
            .collect(),
        EventMsg::ExecCommandEnd(event) => {
            let evidence_type = command_evidence_type(&event.command);
            vec![protocol_candidate(
                format!("evidence_native_command_{}", sanitize_id_component(&event.call_id)),
                evidence_type,
                format!("native://exec/{}", event.call_id),
                "arl-codex-core",
                format!(
                    "Native Codex command completed with status {:?} and exit code {}.",
                    event.status, event.exit_code
                ),
            )]
        }
        EventMsg::PatchApplyEnd(event)
            if event.success && event.status == PatchApplyStatus::Completed =>
        {
            event
                .changes
                .keys()
                .map(|path| {
                    let uri = path.to_string_lossy().replace('\\', "/");
                    protocol_candidate(
                        format!(
                            "evidence_native_file_change_{}_{}",
                            sanitize_id_component(&event.call_id),
                            sanitize_id_component(&uri)
                        ),
                        "file_change",
                        uri,
                        "arl-codex-core",
                        "Native Codex patch application changed a workspace file.",
                    )
                })
                .collect()
        }
        EventMsg::McpToolCallEnd(event) if event.is_success() => vec![protocol_candidate(
            format!("evidence_native_mcp_{}", sanitize_id_component(&event.call_id)),
            "codex_item",
            format!("native://mcp/{}/{}", event.invocation.server, event.call_id),
            "arl-codex-core",
            format!(
                "Native Codex MCP tool call completed successfully: {}/{}.",
                event.invocation.server, event.invocation.tool
            ),
        )],
        _ => Vec::new(),
    }
}
