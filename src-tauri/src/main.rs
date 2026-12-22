#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod cloud;
mod desktop;
mod domain;
mod mcp;
mod plugins;
mod portable;
mod projects;
mod reports;
mod runner;
mod workspace;
use desktop::workspace;

fn main() {
    let mut args = std::env::args_os().skip(1);
    if args.next().as_deref() == Some("mcp".as_ref()) {
        if let Err(error) = mcp::run(args) {
            eprintln!("Probem MCP: {error}");
            std::process::exit(1);
        }
        return;
    }
    tauri::Builder::default()
        .on_window_event(desktop::on_drop)
        .plugin(tauri_plugin_dialog::init())
        .invoke_handler(tauri::generate_handler![
            workspace,
            projects::projects,
            cloud::cloud_status,
            cloud::cloud_login,
            cloud::cloud_email_login,
            cloud::cloud_signup,
            cloud::cloud_logout,
            cloud::cloud_watch,
            cloud::cloud_rpc
        ])
        .run(tauri::generate_context!())
        .expect("failed to run Probem");
}
