use std::env;
use std::fmt::Write as _;
use std::io::{self, BufRead, Write};
use std::path::PathBuf;
use std::process::Command;

pub const UPSTREAM_COMMIT: &str = "163eac9306e86b38c5ab3986eefd5fd3be616b06";
pub const ARL_PATCHSET: &str = "0.1.0";

const FORBIDDEN_FLAGS: &[&str] = &[
    "--dangerously-bypass-approvals-and-sandbox",
    "--yolo",
    "danger-full-access",
];

pub fn runtime_info_json() -> String {
    format!(
        "{{\"runtime_name\":\"arl-codex\",\"upstream_codex_commit\":\"{}\",\"arl_patchset\":\"{}\",\"dangerous_modes_blocked_by_default\":true,\"mcp_enabled_by_default\":false}}",
        UPSTREAM_COMMIT, ARL_PATCHSET
    )
}

fn json_string_field(line: &str, name: &str) -> Option<String> {
    let needle = format!("\"{name}\":\"");
    let start = line.find(&needle)? + needle.len();
    let rest = &line[start..];
    let end = rest.find('"')?;
    Some(rest[..end].replace("\\\"", "\""))
}

fn json_method(line: &str, method: &str) -> bool {
    line.contains(&format!("\"method\":\"{method}\""))
        || line.contains(&format!("\"method\": \"{method}\""))
}

fn emit_notification(stdout: &mut io::Stdout, method: &str, params: &str) -> io::Result<()> {
    writeln!(
        stdout,
        "{{\"jsonrpc\":\"2.0\",\"method\":\"{}\",\"params\":{}}}",
        method, params
    )?;
    stdout.flush()
}

pub fn contains_forbidden_flag(args: &[String]) -> Option<&'static str> {
    args.iter()
        .find_map(|arg| FORBIDDEN_FLAGS.iter().copied().find(|flag| arg.contains(flag)))
}

pub fn arl_run_root(args: &[String]) -> Option<PathBuf> {
    args.windows(2)
        .find(|pair| pair[0] == "--arl-run-root")
        .map(|pair| PathBuf::from(&pair[1]))
        .or_else(|| env::var("ARL_RUN_ROOT").ok().map(PathBuf::from))
}

pub fn write_event(run_root: Option<PathBuf>, event_type: &str, payload: &str) -> io::Result<()> {
    if let Some(root) = run_root {
        std::fs::create_dir_all(&root)?;
        let mut file = std::fs::OpenOptions::new()
            .create(true)
            .append(true)
            .open(root.join("arl-codex-runtime-events.jsonl"))?;
        writeln!(
            file,
            "{{\"type\":\"{}\",\"producer\":\"arl-codex-shim\",\"payload\":{}}}",
            event_type, payload
        )?;
    }
    Ok(())
}

fn jsonrpc_id(line: &str) -> String {
    if let Some(start) = line.find("\"id\"") {
        if let Some(colon_offset) = line[start..].find(':') {
            let after_colon = &line[start + colon_offset + 1..];
            let end = after_colon
                .find(',')
                .or_else(|| after_colon.find('}'))
                .unwrap_or(after_colon.len());
            return after_colon[..end].trim().to_string();
        }
    }
    "1".to_string()
}

pub fn delegate_to_codex(args: &[String]) -> i32 {
    if let Some(flag) = contains_forbidden_flag(args) {
        eprintln!("blocked by ARL policy: {flag}");
        return 64;
    }

    let codex = env::var("ARL_STOCK_CODEX").unwrap_or_else(|_| "codex.cmd".to_string());
    let filtered: Vec<String> = args
        .iter()
        .enumerate()
        .filter_map(|(index, arg)| {
            if arg == "--arl-run-root" || index > 0 && args[index - 1] == "--arl-run-root" {
                None
            } else {
                Some(arg.clone())
            }
        })
        .collect();

    match Command::new(codex).args(filtered).status() {
        Ok(status) => status.code().unwrap_or(1),
        Err(error) => {
            eprintln!("failed to launch stock Codex: {error}");
            127
        }
    }
}

pub fn handle_jsonrpc_stdio(run_root: Option<PathBuf>) -> io::Result<()> {
    let stdin = io::stdin();
    let mut stdout = io::stdout();
    let mut thread_counter: usize = 1;
    let mut turn_counter: usize = 1;
    let mut policy_json = "{\"sandbox\":\"workspace-write\",\"approval_policy\":\"never\",\"network\":\"none\"}".to_string();
    for line in stdin.lock().lines() {
        let line = line?;
        if line.trim().is_empty() {
            continue;
        }
        let id = jsonrpc_id(&line);
        if json_method(&line, "initialize") {
            let payload = format!(
                "{{\"protocol_version\":\"arl-app-server-shim-0.1.0\",\"server_info\":{}}}",
                runtime_info_json()
            );
            writeln!(stdout, "{{\"jsonrpc\":\"2.0\",\"id\":{},\"result\":{payload}}}", id)?;
            stdout.flush()?;
            write_event(run_root.clone(), "initialize", &payload)?;
            continue;
        }
        if json_method(&line, "arl.runtime.info") {
            writeln!(
                stdout,
                "{{\"jsonrpc\":\"2.0\",\"id\":{},\"result\":{}}}",
                id,
                runtime_info_json()
            )?;
            stdout.flush()?;
            write_event(run_root.clone(), "arl.runtime.info", &runtime_info_json())?;
            continue;
        }
        if json_method(&line, "arl.run.attach") {
            let mut payload = String::new();
            let _ = write!(payload, "{{\"attached\":true,\"run_root_present\":{}}}", run_root.is_some());
            writeln!(stdout, "{{\"jsonrpc\":\"2.0\",\"id\":{},\"result\":{payload}}}", id)?;
            stdout.flush()?;
            write_event(run_root.clone(), "arl.run.attach", &payload)?;
            continue;
        }
        if json_method(&line, "arl.run.status") {
            let payload = format!(
                "{{\"attached\":{},\"run_root\":\"{}\",\"threads\":{},\"policy\":{}}}",
                run_root.is_some(),
                run_root
                    .as_ref()
                    .map(|root| root.display().to_string().replace('\\', "\\\\"))
                    .unwrap_or_default(),
                thread_counter.saturating_sub(1),
                policy_json
            );
            writeln!(stdout, "{{\"jsonrpc\":\"2.0\",\"id\":{},\"result\":{payload}}}", id)?;
            stdout.flush()?;
            write_event(run_root.clone(), "arl.run.status", &payload)?;
            continue;
        }
        if json_method(&line, "arl.policy.get") {
            writeln!(stdout, "{{\"jsonrpc\":\"2.0\",\"id\":{},\"result\":{policy_json}}}", id)?;
            stdout.flush()?;
            write_event(run_root.clone(), "arl.policy.get", &policy_json)?;
            continue;
        }
        if json_method(&line, "arl.policy.set") {
            if let Some(params_start) = line.find("\"params\":") {
                let mut params = line[params_start + "\"params\":".len()..].trim().to_string();
                if params.ends_with('}') {
                    params.pop();
                }
                if params.starts_with('{') {
                    policy_json = params;
                }
            }
            let payload = format!("{{\"updated\":true,\"policy\":{policy_json}}}");
            writeln!(stdout, "{{\"jsonrpc\":\"2.0\",\"id\":{},\"result\":{payload}}}", id)?;
            stdout.flush()?;
            write_event(run_root.clone(), "arl.policy.set", &payload)?;
            continue;
        }
        if json_method(&line, "arl.evidence.list") {
            let evidence = run_root
                .as_ref()
                .and_then(|root| std::fs::read_to_string(root.join("evidence.json")).ok())
                .unwrap_or_else(|| "[]".to_string())
                .replace('\n', "")
                .replace('\r', "");
            let payload = format!("{{\"evidence\":{evidence}}}");
            writeln!(stdout, "{{\"jsonrpc\":\"2.0\",\"id\":{},\"result\":{payload}}}", id)?;
            stdout.flush()?;
            write_event(run_root.clone(), "arl.evidence.list", &payload)?;
            continue;
        }
        if json_method(&line, "thread/start") || json_method(&line, "arl.thread.create_for_role") {
            let role = json_string_field(&line, "role").unwrap_or_else(|| "agent".to_string());
            let objective_id = json_string_field(&line, "objective_id").unwrap_or_else(|| "objective".to_string());
            let thread_id = format!("arl-thread-{}-{}", objective_id, thread_counter);
            thread_counter += 1;
            let payload = format!(
                "{{\"thread\":{{\"id\":\"{}\",\"role\":\"{}\",\"objective_id\":\"{}\",\"status\":\"idle\"}}}}",
                thread_id, role, objective_id
            );
            writeln!(stdout, "{{\"jsonrpc\":\"2.0\",\"id\":{},\"result\":{payload}}}", id)?;
            stdout.flush()?;
            emit_notification(
                &mut stdout,
                "thread/started",
                &format!("{{\"thread_id\":\"{}\",\"role\":\"{}\",\"objective_id\":\"{}\"}}", thread_id, role, objective_id),
            )?;
            write_event(run_root.clone(), "thread.started", &payload)?;
            continue;
        }
        if json_method(&line, "turn/start") {
            let thread_id = json_string_field(&line, "thread_id").unwrap_or_else(|| "arl-thread-unknown".to_string());
            let role = json_string_field(&line, "role").unwrap_or_else(|| "agent".to_string());
            let turn_id = format!("arl-turn-{}", turn_counter);
            turn_counter += 1;
            let payload = format!(
                "{{\"turn\":{{\"id\":\"{}\",\"thread_id\":\"{}\",\"status\":\"completed\"}}}}",
                turn_id, thread_id
            );
            writeln!(stdout, "{{\"jsonrpc\":\"2.0\",\"id\":{},\"result\":{payload}}}", id)?;
            stdout.flush()?;
            emit_notification(
                &mut stdout,
                "turn/started",
                &format!("{{\"thread_id\":\"{}\",\"turn_id\":\"{}\",\"role\":\"{}\"}}", thread_id, turn_id, role),
            )?;
            emit_notification(
                &mut stdout,
                "item/completed",
                &format!(
                    "{{\"thread_id\":\"{}\",\"turn_id\":\"{}\",\"item\":{{\"type\":\"agent_message\",\"text\":\"ARL shim completed a typed fixture turn.\"}}}}",
                    thread_id, turn_id
                ),
            )?;
            emit_notification(
                &mut stdout,
                "turn/completed",
                &format!("{{\"thread_id\":\"{}\",\"turn_id\":\"{}\",\"status\":\"completed\"}}", thread_id, turn_id),
            )?;
            write_event(run_root.clone(), "turn.completed", &payload)?;
            continue;
        }
        if json_method(&line, "arl.approval.respond") {
            let approval_id = json_string_field(&line, "approval_id").unwrap_or_else(|| "approval_unknown".to_string());
            let decision = json_string_field(&line, "decision").unwrap_or_else(|| "deny".to_string());
            let payload = format!("{{\"approval_id\":\"{}\",\"decision\":\"{}\",\"accepted\":true}}", approval_id, decision);
            writeln!(stdout, "{{\"jsonrpc\":\"2.0\",\"id\":{},\"result\":{payload}}}", id)?;
            stdout.flush()?;
            emit_notification(&mut stdout, "approval/decided", &payload)?;
            write_event(run_root.clone(), "approval.decided", &payload)?;
            continue;
        }
        if json_method(&line, "arl.run.cancel") {
            let payload = "{\"cancelled\":true}";
            writeln!(stdout, "{{\"jsonrpc\":\"2.0\",\"id\":{},\"result\":{payload}}}", id)?;
            stdout.flush()?;
            emit_notification(&mut stdout, "run/cancelled", payload)?;
            write_event(run_root.clone(), "run.cancelled", payload)?;
            continue;
        }
        writeln!(
            stdout,
            "{{\"jsonrpc\":\"2.0\",\"id\":{},\"error\":{{\"code\":-32601,\"message\":\"method not found\"}}}}",
            id
        )?;
        stdout.flush()?;
    }
    Ok(())
}
