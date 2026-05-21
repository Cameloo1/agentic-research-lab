use std::env;
use std::process::ExitCode;

use arl_codex_shim::{arl_run_root, contains_forbidden_flag, handle_jsonrpc_stdio, runtime_info_json, write_event};

fn main() -> ExitCode {
    let args: Vec<String> = env::args().skip(1).collect();
    if args.iter().any(|arg| arg == "--version" || arg == "-V") {
        println!("arl-codexd 0.1.0");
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
    let _ = write_event(run_root.clone(), "arl.codexd.started", &runtime_info_json());
    if args.iter().any(|arg| arg == "--listen") {
        if let Err(error) = handle_jsonrpc_stdio(run_root) {
            eprintln!("arl-codexd stdio error: {error}");
            return ExitCode::from(1);
        }
        return ExitCode::SUCCESS;
    }
    println!("{}", runtime_info_json());
    ExitCode::SUCCESS
}

