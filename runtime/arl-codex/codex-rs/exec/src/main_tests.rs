use super::*;
use pretty_assertions::assert_eq;

fn args(values: &[&str]) -> Vec<String> {
    values.iter().map(|value| (*value).to_string()).collect()
}

#[test]
fn arl_runtime_info_action_uses_core_runtime_info() {
    let action = arl_startup_action(&args(&["arl-codex-exec", "--arl-runtime-info"])).unwrap();
    let ArlStartupAction::RuntimeInfo(info) = action else {
        panic!("expected runtime info action");
    };

    assert_eq!(info["runtime_name"], "arl-codex");
    assert_eq!(
        info["upstream_codex_commit"],
        "163eac9306e86b38c5ab3986eefd5fd3be616b06"
    );
}

#[test]
fn arl_startup_blocks_dangerous_exec_modes() {
    let error = arl_startup_action(&args(&[
        "arl-codex-exec",
        "exec",
        "--sandbox",
        "danger-full-access",
    ]))
    .unwrap_err();

    assert!(error.to_string().contains("blocked by ARL policy"));
}

#[test]
fn top_cli_parses_resume_prompt_after_config_flag() {
    const PROMPT: &str = "echo resume-with-global-flags-after-subcommand";
    let cli = TopCli::parse_from([
        "codex-exec",
        "resume",
        "--last",
        "--json",
        "--model",
        "gpt-5.2-codex",
        "--config",
        "reasoning_level=xhigh",
        "--dangerously-bypass-approvals-and-sandbox",
        "--skip-git-repo-check",
        PROMPT,
    ]);

    let Some(codex_exec::Command::Resume(args)) = cli.inner.command else {
        panic!("expected resume command");
    };
    let effective_prompt = args.prompt.clone().or_else(|| {
        if args.last {
            args.session_id.clone()
        } else {
            None
        }
    });
    assert_eq!(effective_prompt.as_deref(), Some(PROMPT));
    assert_eq!(cli.config_overrides.raw_overrides.len(), 1);
    assert_eq!(
        cli.config_overrides.raw_overrides[0],
        "reasoning_level=xhigh"
    );
}
