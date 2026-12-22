mod files;
mod http_client;
mod integrations;
mod local_ci;
mod project_scripts;
mod repositories;
use crate::{
    domain::{field, Result},
    runner,
    workspace::*,
};
pub(crate) use files::on_drop;
use serde_json::{json, Value};
use std::io::Read;
use tauri::Manager;
use tauri_plugin_dialog::DialogExt;
async fn choose_report(app: &tauri::AppHandle, project: &str) -> Result<Option<String>> {
    let dialog = app
        .dialog()
        .file()
        .set_title(format!("Import report · {project}"));
    let path = tauri::async_runtime::spawn_blocking(move || dialog.blocking_pick_file())
        .await
        .map_err(|_| "Cannot open file picker")?;
    let Some(path) = path else {
        return Ok(None);
    };
    let path = path.into_path().map_err(|_| "Select a local file")?;
    if !path.is_file() {
        return Err("Select a regular file".into());
    }
    let mut raw = String::new();
    std::fs::File::open(path)
        .map_err(|_| "Cannot open report")?
        .take(4194305)
        .read_to_string(&mut raw)
        .map_err(|_| "Cannot read UTF-8 report")?;
    if raw.len() > 4194304 {
        return Err("Report exceeds 4 MiB".into());
    }

    Ok(Some(raw))
}
fn mcp_setup(directory: &std::path::Path) -> Result<Value> {
    if !directory.ends_with(".probem") {
        return Err("MCP requires a project folder.".into());
    }
    crate::portable::portable_id(directory)?;
    let project = directory.parent().ok_or("Cannot resolve project folder.")?;
    let command = std::env::current_exe().map_err(|_| "Cannot locate the running executable.")?;
    let path = |p: &std::path::Path| {
        p.to_str()
            .filter(|s| p.is_absolute() && !s.chars().any(char::is_control))
            .map(str::to_owned)
            .ok_or("MCP setup requires an absolute UTF-8 path without control characters.")
    };
    Ok(json!({"command": path(&command)?, "project": path(project)?}))
}

#[test]
fn mcp_setup_is_bound_to_a_project_folder() {
    let temp = tempfile::tempdir().unwrap();
    let dir = temp.path().join(".probem");
    std::fs::create_dir(&dir).unwrap();
    assert!(mcp_setup(&dir).is_err());
    std::fs::write(dir.join("project.json"), r#"{"version":1,"id":"P1"}"#).unwrap();
    let config = mcp_setup(&dir).unwrap();
    assert_eq!(config["command"], json!(std::env::current_exe().unwrap()));
    assert_eq!(config["project"], json!(temp.path()));
}

#[tauri::command]
pub async fn workspace(
    app: tauri::AppHandle,
    project: String,
    token: String,
    op: String,
    mut data: Value,
    webview: tauri::Webview,
) -> Result<Value> {
    let root = app
        .path()
        .app_data_dir()
        .map_err(|_| "Storage unavailable")?;
    #[cfg(feature = "host")]
    if op == "logout" && !token.is_empty() {
        let owner = token.clone();
        tauri::async_runtime::spawn_blocking(move || crate::host::signed_out(&owner))
            .await
            .map_err(|_| "Cannot stop host")?;
    }
    let mut db = open(&root, &project)?;
    if op == "configured" {
        return configured(&db);
    }
    if op == "login" {
        return login(&mut db, &project, &data, false);
    }
    let role = authorize(&db, &project, &token)?;
    if op == "logout" {
        logout(&token)?;
        return Ok(json!(true));
    }
    check_project_access(&role, &op)?;
    #[cfg(feature = "host")]
    if matches!(
        op.as_str(),
        "host_start"
            | "host_stop"
            | "host_status"
            | "invite_create"
            | "invite_list"
            | "invite_revoke"
    ) {
        if !matches!(role.as_str(), "personal" | "lead") {
            return Err("Only the QA lead can manage hosting.".into());
        }
        let directory = data_dir(&db)?;
        if directory.file_name() != Some(".probem".as_ref()) {
            return Err("Open a project folder before hosting.".into());
        }
        if op.starts_with("invite_") {
            return guest_admin(&mut db, &op, &data);
        }
        let folder = directory.parent().ok_or("Missing folder")?.to_owned();
        return tauri::async_runtime::spawn_blocking(move || {
            crate::host::control(folder, &op, token)
        })
        .await
        .map_err(|_| "Cannot manage host")?;
    }
    if op == "version" {
        return workspace_version(&db);
    }
    if op == "change_password" {
        return change_password(&mut db, &project, &token, &data);
    }
    if op == "setup" && role == "personal" {
        return login(&mut db, &project, &data, true);
    }
    if matches!(op.as_str(), "accounts" | "add_account" | "remove_account") {
        return accounts(&mut db, &role, &op, &data);
    }
    let directory = data_dir(&db)?.join("attachments");
    match op.as_str() {
        "mcp_setup" => return mcp_setup(data_dir(&db)?),
        "mcp_issue" | "mcp_revoke" => {
            mcp_setup(data_dir(&db)?)?;
            return mcp_grant(&mut db, &project, &token, &op, &data);
        }
        "repositories" | "link_repository" | "unlink_repository" | "repository_config"
        | "repository_run" => {
            if role != "personal" {
                return Err("Repository access requires a personal project".into());
            }
            if op == "repository_run" {
                return project_scripts::run(&app, &root, &project, &data).await;
            }
            return repositories::manage(&app, &root, &project, &op, &data).await;
        }
        "local_ci" => return local_ci::inspect(data_dir(&db)?),
        "runner_images" | "runner_status" | "runner_pin" | "runner_unpin" => {
            return integrations::configure(&app, &mut db, &project, &token, &role, &op, &data)
                .await;
        }
        "manual" | "defect" | "finding_files" | "requirement" => {
            files::validate(&directory, &data)?
        }
        "requirements_import" => {
            for item in data["items"].as_array().ok_or("Missing records")? {
                files::validate(&directory, item)?;
            }
        }
        "attach_finding"
        | "preview_attachment"
        | "attach_requirement"
        | "download_attachment"
        | "import_requirements_file"
        | "download_stage"
        | "export_requirements_file" => {
            return files::FileAction {
                db: &mut db,
                project: &project,
                token: &token,
                directory: &directory,
            }
            .run(&app, &op, &data)
            .await;
        }
        _ => {}
    }
    let mut action = op.as_str();
    if action == "http_test" {
        let state = live(&db)?;
        data = http_client::execute(&state, &role, &data).await?;
        authorize(&db, &project, &token)?;
    }
    if action == "import" {
        if live(&db)?["ready"] != true {
            return Err("Confirm readiness first".into());
        }
        let Some(report) = choose_report(&app, &project).await? else {
            return Ok(json!("Import cancelled"));
        };
        authorize(&db, &project, &token)?;
        data["raw"] = json!(report);
    }
    if matches!(action, "run" | "cancel") {
        if action == "cancel" {
            runner::cancel(&project)?;
            return Ok(json!("Cancellation requested"));
        }
        let state = live(&db)?;
        if state["ready"] != true || data["version"] != state["version"] {
            return Err("Confirm current readiness".into());
        }
        let profile = integrations::profile(&data)?;
        let progress = serde_json::from_value::<Option<tauri::ipc::JavaScriptChannelId>>(
            data["progress"].clone(),
        )
        .map_err(|_| "Invalid progress channel.")?
        .map(|id| id.channel_on(webview));
        let job = log(&db, &role, "start", &profile)?;
        let (format, raw) = match runner::run(
            &root,
            project.clone(),
            profile,
            progress,
            role == "personal",
        )
        .await
        {
            Ok(r) => r,
            Err(e) => {
                log(&db, &role, "failed", &format!("J{job} · {e}"))?;
                return Err(e);
            }
        };
        authorize(&db, &project, &token)?;
        data = json!({"raw":raw,"format":format,"receipt":format!("runner-J{job}"),"version":state["version"]});
        action = "import";
    }
    let result = perform(&mut db, &root, &project, &role, action, &data);
    if result.is_err() {
        log(&db, &role, "rejected", action)?;
    }
    result
}
