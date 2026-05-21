use serde_json::json;
use std::collections::HashMap;
use std::path::PathBuf;
use std::time::Duration;

use crate::arl::ARL_UPSTREAM_CODEX_COMMIT;
use crate::arl::codex_home_override_from_arl_env;
use crate::arl::event_envelope;
use crate::arl::evidence_candidate;
use crate::arl::evidence_candidate_event;
use crate::arl::evidence_candidates_for_codex_event;
use crate::arl::runtime_info;
use crate::arl::validate_runtime_args;
use codex_protocol::mcp::CallToolResult;
use codex_protocol::protocol::EventMsg;
use codex_protocol::protocol::ExecCommandEndEvent;
use codex_protocol::protocol::ExecCommandSource;
use codex_protocol::protocol::ExecCommandStatus;
use codex_protocol::protocol::FileChange;
use codex_protocol::protocol::McpInvocation;
use codex_protocol::protocol::McpToolCallEndEvent;
use codex_protocol::protocol::PatchApplyEndEvent;
use codex_protocol::protocol::PatchApplyStatus;
use codex_protocol::protocol::TurnCompleteEvent;
use codex_utils_absolute_path::AbsolutePathBuf;

#[test]
fn arl_runtime_info_is_pinned_to_upstream_commit() {
    let info = runtime_info();
    assert_eq!(info.runtime_name, "arl-codex");
    assert_eq!(info.upstream_codex_commit, ARL_UPSTREAM_CODEX_COMMIT);
    assert_eq!(info.arl_patchset, "0.1.0");
    assert!(info.dangerous_modes_blocked_by_default);
    assert!(!info.mcp_enabled_by_default);
}

#[test]
fn arl_policy_blocks_dangerous_runtime_args() {
    assert!(validate_runtime_args(["exec", "--sandbox", "workspace-write"]).is_ok());
    let error = validate_runtime_args(["exec", "--sandbox", "danger-full-access"])
        .expect_err("danger-full-access must be blocked");
    assert!(error.contains("blocked by ARL policy"));
    assert!(validate_runtime_args(["--yolo"]).is_err());
    assert!(validate_runtime_args(["--dangerously-bypass-approvals-and-sandbox"]).is_err());
}

#[test]
fn arl_codex_home_override_uses_non_empty_arl_home() {
    assert_eq!(
        codex_home_override_from_arl_env(Some(r"C:\arl\codex-home")).as_deref(),
        Some(r"C:\arl\codex-home")
    );
    assert_eq!(codex_home_override_from_arl_env(Some("   ")), None);
    assert_eq!(codex_home_override_from_arl_env(None), None);
}

#[test]
fn arl_event_envelope_preserves_payload() {
    let envelope = event_envelope(
        "run_1",
        7,
        "runtime.turn_completed",
        "arl-codexd",
        json!({ "status": "completed" }),
    );
    assert_eq!(envelope.run_id, "run_1");
    assert_eq!(envelope.sequence, 7);
    assert_eq!(envelope.event_type, "runtime.turn_completed");
    assert_eq!(envelope.payload["status"], "completed");
}

#[test]
fn arl_evidence_candidate_event_preserves_artifact_metadata() {
    let candidate = evidence_candidate(
        "evidence_001",
        "test_result",
        "artifacts/test-output.txt",
        "arl-codex-exec",
        "native test output",
        Some("sha256:abc".to_string()),
    );

    let envelope = evidence_candidate_event("run_1", 8, candidate)
        .expect("evidence candidate should serialize");
    assert_eq!(envelope.run_id, "run_1");
    assert_eq!(envelope.sequence, 8);
    assert_eq!(envelope.event_type, "evidence.candidate.created");
    assert_eq!(envelope.producer, "arl-codex-exec");
    assert_eq!(envelope.payload["evidence_id"], "evidence_001");
    assert_eq!(envelope.payload["evidence_type"], "test_result");
    assert_eq!(envelope.payload["uri"], "artifacts/test-output.txt");
    assert_eq!(envelope.payload["hash"], "sha256:abc");
}

#[test]
fn arl_native_event_mapper_marks_final_messages_as_evidence_candidates() {
    let candidates = evidence_candidates_for_codex_event(&EventMsg::TurnComplete(TurnCompleteEvent {
        turn_id: "turn_1".to_string(),
        last_agent_message: Some("done".to_string()),
        completed_at: None,
        duration_ms: None,
        time_to_first_token_ms: None,
    }));
    assert_eq!(candidates.len(), 1);
    assert_eq!(candidates[0].evidence_type, "codex_final_message");
    assert_eq!(candidates[0].uri, "native://turn/turn_1/final-message");
}

#[test]
fn arl_native_event_mapper_marks_test_commands_as_test_result_candidates() {
    let cwd = AbsolutePathBuf::from_absolute_path(std::env::current_dir().expect("cwd"))
        .expect("cwd should be absolute");
    let candidates = evidence_candidates_for_codex_event(&EventMsg::ExecCommandEnd(
        ExecCommandEndEvent {
            call_id: "call_test".to_string(),
            process_id: None,
            turn_id: "turn_1".to_string(),
            completed_at_ms: 0,
            command: vec!["cargo".to_string(), "test".to_string()],
            cwd,
            parsed_cmd: Vec::new(),
            source: ExecCommandSource::Agent,
            interaction_input: None,
            stdout: "ok".to_string(),
            stderr: String::new(),
            aggregated_output: "ok".to_string(),
            exit_code: 0,
            duration: Duration::from_millis(10),
            formatted_output: "ok".to_string(),
            status: ExecCommandStatus::Completed,
        },
    ));
    assert_eq!(candidates.len(), 1);
    assert_eq!(candidates[0].evidence_type, "test_result");
    assert_eq!(candidates[0].uri, "native://exec/call_test");
}

#[test]
fn arl_native_event_mapper_marks_patch_files_as_file_change_candidates() {
    let mut changes = HashMap::new();
    changes.insert(
        PathBuf::from("src/lib.rs"),
        FileChange::Add {
            content: "pub fn f() {}".to_string(),
        },
    );
    let candidates = evidence_candidates_for_codex_event(&EventMsg::PatchApplyEnd(
        PatchApplyEndEvent {
            call_id: "patch_1".to_string(),
            turn_id: "turn_1".to_string(),
            stdout: String::new(),
            stderr: String::new(),
            success: true,
            changes,
            status: PatchApplyStatus::Completed,
        },
    ));
    assert_eq!(candidates.len(), 1);
    assert_eq!(candidates[0].evidence_type, "file_change");
    assert_eq!(candidates[0].uri, "src/lib.rs");
}

#[test]
fn arl_native_event_mapper_marks_successful_mcp_results_as_codex_item_candidates() {
    let candidates = evidence_candidates_for_codex_event(&EventMsg::McpToolCallEnd(
        McpToolCallEndEvent {
            call_id: "mcp_1".to_string(),
            invocation: McpInvocation {
                server: "docs".to_string(),
                tool: "search".to_string(),
                arguments: Some(json!({ "q": "arl" })),
            },
            mcp_app_resource_uri: None,
            duration: Duration::from_millis(5),
            result: Ok(CallToolResult {
                content: Vec::new(),
                structured_content: None,
                is_error: Some(false),
                meta: None,
            }),
        },
    ));
    assert_eq!(candidates.len(), 1);
    assert_eq!(candidates[0].evidence_type, "codex_item");
    assert_eq!(candidates[0].uri, "native://mcp/docs/mcp_1");
}
