use arl_codex_shim::{contains_forbidden_flag, runtime_info_json};

#[test]
fn runtime_info_contains_upstream_commit() {
    let info = runtime_info_json();
    assert!(info.contains("163eac9306e86b38c5ab3986eefd5fd3be616b06"));
    assert!(info.contains("\"dangerous_modes_blocked_by_default\":true"));
}

#[test]
fn dangerous_flags_are_blocked() {
    let args = vec!["exec".to_string(), "--sandbox".to_string(), "danger-full-access".to_string()];
    assert_eq!(contains_forbidden_flag(&args), Some("danger-full-access"));
}

