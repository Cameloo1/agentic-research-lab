use clap::Parser;
use codex_app_server::AppServerRuntimeOptions;
use codex_app_server::AppServerTransport;
use codex_app_server::AppServerWebsocketAuthArgs;
use codex_app_server::PluginStartupTasks;
use codex_app_server::run_main_with_transport_options;
use codex_arg0::Arg0DispatchPaths;
use codex_arg0::arg0_dispatch_or_else;
use codex_config::LoaderOverrides;
use codex_core::arl::apply_arl_codex_home_env;
use codex_core::arl::runtime_info;
use codex_core::arl::validate_runtime_args;
use codex_protocol::protocol::SessionSource;
use codex_utils_cli::CliConfigOverrides;
use serde_json::Value;
use std::path::PathBuf;

// Debug-only test hook: lets integration tests point the server at a temporary
// managed config file without writing to /etc.
const MANAGED_CONFIG_PATH_ENV_VAR: &str = "CODEX_APP_SERVER_MANAGED_CONFIG_PATH";
const DISABLE_MANAGED_CONFIG_ENV_VAR: &str = "CODEX_APP_SERVER_DISABLE_MANAGED_CONFIG";

#[derive(Debug, PartialEq)]
enum ArlStartupAction {
    Continue,
    RuntimeInfo(Value),
}

fn arl_startup_action(args: &[String]) -> anyhow::Result<ArlStartupAction> {
    let runtime_args = args.iter().skip(1).map(String::as_str);
    if runtime_args.clone().any(|arg| arg == "--arl-runtime-info") {
        return Ok(ArlStartupAction::RuntimeInfo(serde_json::to_value(
            runtime_info(),
        )?));
    }

    validate_runtime_args(runtime_args).map_err(anyhow::Error::msg)?;
    Ok(ArlStartupAction::Continue)
}

#[derive(Debug, Parser)]
struct AppServerArgs {
    /// Transport endpoint URL. Supported values: `stdio://` (default),
    /// `unix://`, `unix://PATH`, `ws://IP:PORT`, `off`.
    #[arg(
        long = "listen",
        value_name = "URL",
        default_value = AppServerTransport::DEFAULT_LISTEN_URL
    )]
    listen: AppServerTransport,

    /// Session source used to derive product restrictions and metadata.
    #[arg(
        long = "session-source",
        value_name = "SOURCE",
        default_value = "vscode",
        value_parser = SessionSource::from_startup_arg
    )]
    session_source: SessionSource,

    #[command(flatten)]
    auth: AppServerWebsocketAuthArgs,

    /// Hidden debug-only test hook used by integration tests that spawn the
    /// production app-server binary.
    #[cfg(debug_assertions)]
    #[arg(long = "disable-plugin-startup-tasks-for-tests", hide = true)]
    disable_plugin_startup_tasks_for_tests: bool,
}

fn main() -> anyhow::Result<()> {
    let args = std::env::args().collect::<Vec<_>>();
    match arl_startup_action(&args)? {
        ArlStartupAction::Continue => {}
        ArlStartupAction::RuntimeInfo(info) => {
            println!("{}", serde_json::to_string(&info)?);
            return Ok(());
        }
    }
    apply_arl_codex_home_env();

    arg0_dispatch_or_else(|arg0_paths: Arg0DispatchPaths| async move {
        let args = AppServerArgs::parse();
        let loader_overrides = if disable_managed_config_from_debug_env() {
            LoaderOverrides::without_managed_config_for_tests()
        } else {
            managed_config_path_from_debug_env()
                .map(LoaderOverrides::with_managed_config_path_for_tests)
                .unwrap_or_default()
        };
        let transport = args.listen;
        let session_source = args.session_source;
        let auth = args.auth.try_into_settings()?;
        let mut runtime_options = AppServerRuntimeOptions::default();
        #[cfg(debug_assertions)]
        if args.disable_plugin_startup_tasks_for_tests {
            runtime_options.plugin_startup_tasks = PluginStartupTasks::Skip;
        }

        run_main_with_transport_options(
            arg0_paths,
            CliConfigOverrides::default(),
            loader_overrides,
            /*default_analytics_enabled*/ false,
            transport,
            session_source,
            auth,
            runtime_options,
        )
        .await?;
        Ok(())
    })
}

fn disable_managed_config_from_debug_env() -> bool {
    #[cfg(debug_assertions)]
    {
        if let Ok(value) = std::env::var(DISABLE_MANAGED_CONFIG_ENV_VAR) {
            return matches!(value.as_str(), "1" | "true" | "TRUE" | "yes" | "YES");
        }
    }

    false
}

fn managed_config_path_from_debug_env() -> Option<PathBuf> {
    #[cfg(debug_assertions)]
    {
        if let Ok(value) = std::env::var(MANAGED_CONFIG_PATH_ENV_VAR) {
            return if value.is_empty() {
                None
            } else {
                Some(PathBuf::from(value))
            };
        }
    }

    None
}

#[cfg(test)]
mod tests {
    use super::*;
    use pretty_assertions::assert_eq;

    fn args(values: &[&str]) -> Vec<String> {
        values.iter().map(|value| (*value).to_string()).collect()
    }

    #[test]
    fn arl_runtime_info_action_uses_core_runtime_info() {
        let action = arl_startup_action(&args(&["arl-codexd", "--arl-runtime-info"])).unwrap();
        let ArlStartupAction::RuntimeInfo(info) = action else {
            panic!("expected runtime info action");
        };

        assert_eq!(info["runtime_name"], "arl-codex");
        assert_eq!(info["mcp_enabled_by_default"], false);
    }

    #[test]
    fn arl_startup_blocks_dangerous_app_server_modes() {
        let error = arl_startup_action(&args(&[
            "arl-codexd",
            "--dangerously-bypass-approvals-and-sandbox",
        ]))
        .unwrap_err();

        assert!(error.to_string().contains("blocked by ARL policy"));
    }
}
