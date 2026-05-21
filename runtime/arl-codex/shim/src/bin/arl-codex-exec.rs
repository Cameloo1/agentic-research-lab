use std::env;
use std::process::ExitCode;

use arl_codex_shim::{arl_run_root, contains_forbidden_flag, delegate_to_codex, runtime_info_json, write_event};

fn main() -> ExitCode {
    let args: Vec<String> = env::args().skip(1).collect();
    if args.iter().any(|arg| arg == "--version" || arg == "-V") {
        println!("arl-codex-exec 0.1.0");
        return ExitCode::SUCCESS;
    }
    if args.iter().any(|arg| arg == "arl-runtime-info" || arg == "--arl-runtime-info") {
        println!("{}", runtime_info_json());
        return ExitCode::SUCCESS;
    }
    if let Some(flag) = contains_forbidden_flag(&args) {
        eprintln!("blocked by ARL policy: {flag}");
        return ExitCode::from(64);
    }
    let run_root = arl_run_root(&args);
    let _ = write_event(run_root, "arl.exec.started", &runtime_info_json());
    ExitCode::from(delegate_to_codex(&args) as u8)
}

