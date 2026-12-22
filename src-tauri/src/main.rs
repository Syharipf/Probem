#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod cloud;
mod desktop;
mod domain;
#[cfg(feature = "host")]
mod host;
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
    let command = args.next();
    #[cfg(feature = "host")]
    if command.as_deref() == Some("host".as_ref()) {
        if let Err(error) = host::run(args) {
            eprintln!("Probem Host: {error}");
            std::process::exit(1);
        }
        return;
    }
    if command.as_deref() == Some("mcp".as_ref()) {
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
        .build(tauri::generate_context!())
        .expect("failed to build Probem")
        .run(|_, _event| {
            #[cfg(feature = "host")]
            if matches!(_event, tauri::RunEvent::Exit) {
                host::shutdown()
            }
        });
}
