use crate::arl_protocol::ARL_METHOD_APPROVAL_RESPOND;
use crate::arl_protocol::ARL_METHOD_EVIDENCE_LIST;
use crate::arl_protocol::ARL_METHOD_POLICY_GET;
use crate::arl_protocol::ARL_METHOD_POLICY_SET;
use crate::arl_protocol::ARL_METHOD_RUN_ATTACH;
use crate::arl_protocol::ARL_METHOD_RUN_CANCEL;
use crate::arl_protocol::ARL_METHOD_RUN_STATUS;
use crate::arl_protocol::ARL_METHOD_RUNTIME_INFO;
use crate::arl_protocol::ARL_METHOD_THREAD_CREATE_FOR_ROLE;
use crate::arl_protocol::arl_initialize_capability;
use crate::arl_protocol::arl_methods;
use crate::arl_protocol::handle_arl_request;
use crate::arl_protocol::is_arl_method;
use serde_json::json;

#[test]
fn arl_app_server_method_registry_contains_required_methods() {
    let methods = arl_methods();
    let names = methods
        .iter()
        .map(|method| method.method)
        .collect::<Vec<_>>();
    assert_eq!(names.len(), 9);
    assert!(names.contains(&ARL_METHOD_RUNTIME_INFO));
    assert!(names.contains(&ARL_METHOD_RUN_ATTACH));
    assert!(names.contains(&ARL_METHOD_RUN_STATUS));
    assert!(names.contains(&ARL_METHOD_POLICY_GET));
    assert!(names.contains(&ARL_METHOD_POLICY_SET));
    assert!(names.contains(&ARL_METHOD_EVIDENCE_LIST));
    assert!(names.contains(&ARL_METHOD_APPROVAL_RESPOND));
    assert!(names.contains(&ARL_METHOD_THREAD_CREATE_FOR_ROLE));
    assert!(names.contains(&ARL_METHOD_RUN_CANCEL));
    assert!(
        methods
            .iter()
            .find(|method| method.method == ARL_METHOD_RUNTIME_INFO)
            .is_some_and(|method| !method.requires_run_context)
    );
    assert!(
        methods
            .iter()
            .filter(|method| method.method != ARL_METHOD_RUNTIME_INFO)
            .all(|method| method.requires_run_context)
    );
}

#[test]
fn arl_app_server_capability_uses_core_runtime_info() {
    let capability = arl_initialize_capability();
    assert_eq!(capability["runtime_name"], "arl-codex");
    assert_eq!(
        capability["upstream_codex_commit"],
        "163eac9306e86b38c5ab3986eefd5fd3be616b06"
    );
    assert_eq!(capability["methods"].as_array().unwrap().len(), 9);
    assert!(is_arl_method("arl.evidence.list"));
    assert!(!is_arl_method("codex.not_arl"));
}

#[test]
fn arl_app_server_request_handler_matches_shim_contract() {
    let info = handle_arl_request(ARL_METHOD_RUNTIME_INFO, json!({})).unwrap();
    assert_eq!(info["runtime_name"], "arl-codex");

    let attached = handle_arl_request(
        ARL_METHOD_RUN_ATTACH,
        json!({ "run_root": ".arl/runs/run_1" }),
    )
    .unwrap();
    assert_eq!(attached["attached"], true);
    assert_eq!(attached["run_root"], ".arl/runs/run_1");

    let approval = handle_arl_request(
        ARL_METHOD_APPROVAL_RESPOND,
        json!({ "approval_id": "approval_1", "decision": "deny" }),
    )
    .unwrap();
    assert_eq!(approval["accepted"], true);
    assert_eq!(approval["decision"], "deny");

    assert!(handle_arl_request("codex.not_arl", json!({})).is_none());
}
