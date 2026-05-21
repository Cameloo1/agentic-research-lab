use codex_core::arl::runtime_info;
use serde::Deserialize;
use serde::Serialize;
use serde_json::Value;

pub const ARL_METHOD_RUNTIME_INFO: &str = "arl.runtime.info";
pub const ARL_METHOD_RUN_ATTACH: &str = "arl.run.attach";
pub const ARL_METHOD_RUN_STATUS: &str = "arl.run.status";
pub const ARL_METHOD_POLICY_GET: &str = "arl.policy.get";
pub const ARL_METHOD_POLICY_SET: &str = "arl.policy.set";
pub const ARL_METHOD_EVIDENCE_LIST: &str = "arl.evidence.list";
pub const ARL_METHOD_APPROVAL_RESPOND: &str = "arl.approval.respond";
pub const ARL_METHOD_THREAD_CREATE_FOR_ROLE: &str = "arl.thread.create_for_role";
pub const ARL_METHOD_RUN_CANCEL: &str = "arl.run.cancel";

#[derive(Debug, Clone, Eq, PartialEq, Serialize, Deserialize)]
pub struct ArlAppServerMethod {
    pub method: &'static str,
    pub requires_run_context: bool,
}

pub fn arl_methods() -> &'static [ArlAppServerMethod] {
    const METHODS: &[ArlAppServerMethod] = &[
        ArlAppServerMethod {
            method: ARL_METHOD_RUNTIME_INFO,
            requires_run_context: false,
        },
        ArlAppServerMethod {
            method: ARL_METHOD_RUN_ATTACH,
            requires_run_context: true,
        },
        ArlAppServerMethod {
            method: ARL_METHOD_RUN_STATUS,
            requires_run_context: true,
        },
        ArlAppServerMethod {
            method: ARL_METHOD_POLICY_GET,
            requires_run_context: true,
        },
        ArlAppServerMethod {
            method: ARL_METHOD_POLICY_SET,
            requires_run_context: true,
        },
        ArlAppServerMethod {
            method: ARL_METHOD_EVIDENCE_LIST,
            requires_run_context: true,
        },
        ArlAppServerMethod {
            method: ARL_METHOD_APPROVAL_RESPOND,
            requires_run_context: true,
        },
        ArlAppServerMethod {
            method: ARL_METHOD_THREAD_CREATE_FOR_ROLE,
            requires_run_context: true,
        },
        ArlAppServerMethod {
            method: ARL_METHOD_RUN_CANCEL,
            requires_run_context: true,
        },
    ];
    METHODS
}

pub fn is_arl_method(method: &str) -> bool {
    arl_methods().iter().any(|item| item.method == method)
}

pub fn arl_initialize_capability() -> serde_json::Value {
    let info = runtime_info();
    serde_json::json!({
        "runtime_name": info.runtime_name,
        "arl_patchset": info.arl_patchset,
        "upstream_codex_commit": info.upstream_codex_commit,
        "methods": arl_methods().iter().map(|item| item.method).collect::<Vec<_>>(),
        "dangerous_modes_blocked_by_default": info.dangerous_modes_blocked_by_default,
        "mcp_enabled_by_default": info.mcp_enabled_by_default
    })
}

pub fn handle_arl_request(method: &str, params: Value) -> Option<Value> {
    match method {
        ARL_METHOD_RUNTIME_INFO => Some(arl_initialize_capability()),
        ARL_METHOD_RUN_ATTACH => Some(serde_json::json!({
            "attached": true,
            "run_root": params.get("run_root").cloned().unwrap_or(Value::Null)
        })),
        ARL_METHOD_RUN_STATUS => Some(serde_json::json!({
            "status": "attached",
            "run_root": params.get("run_root").cloned().unwrap_or(Value::Null)
        })),
        ARL_METHOD_POLICY_GET => Some(serde_json::json!({
            "sandbox": "workspace-write",
            "approval_policy": "never",
            "network": "none"
        })),
        ARL_METHOD_POLICY_SET => Some(serde_json::json!({
            "updated": true,
            "policy": params
        })),
        ARL_METHOD_EVIDENCE_LIST => Some(serde_json::json!({
            "evidence": []
        })),
        ARL_METHOD_APPROVAL_RESPOND => Some(serde_json::json!({
            "accepted": true,
            "approval_id": params.get("approval_id").cloned().unwrap_or(Value::Null),
            "decision": params.get("decision").cloned().unwrap_or(Value::Null)
        })),
        ARL_METHOD_THREAD_CREATE_FOR_ROLE => Some(serde_json::json!({
            "thread": {
                "id": "arl_thread_native_pending",
                "role": params.get("role").cloned().unwrap_or(Value::Null),
                "objective_id": params.get("objective_id").cloned().unwrap_or(Value::Null)
            }
        })),
        ARL_METHOD_RUN_CANCEL => Some(serde_json::json!({
            "cancelled": true,
            "reason": params.get("reason").cloned().unwrap_or(Value::Null)
        })),
        _ => None,
    }
}
