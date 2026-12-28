mod files;
mod automation;
mod closure_backup;
mod environment;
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
fn import_owner(role: &str, token: &str) -> String {
    if token.is_empty() { format!("local:{role}") } else { crate::domain::digest(token) }
}

fn selected_runner_keys(state: &Value, data: &Value) -> Result<Vec<String>> {
    let Some(selection) = data.get("selectedKeys") else { return Ok(Vec::new()) };
    let entries = selection.as_array().filter(|keys| keys.len() <= 50).ok_or("Choose up to 50 case mappings")?;
    let mut selected = Vec::new();
    for entry in entries {
        let key = entry.as_str().filter(|key| !key.is_empty() && key.len() <= 512 && !key.chars().any(char::is_control))
            .ok_or("Invalid case mapping key")?;
        let cases = state["cases"].as_array().ok_or("No cases are available for this project")?;
        if !cases.iter().any(|case| case["key"] == key && !case["datasetIds"].as_array().is_some_and(|ids| !ids.is_empty()) ||
            key.rsplit_once("::").is_some_and(|(base, dataset)| case["key"] == base &&
                case["datasetIds"].as_array().is_some_and(|ids| ids.iter().any(|id| id == dataset)))) {
            return Err("Select a configured case mapping from the active project".into());
        }
        if selected.iter().any(|existing| existing == key) { return Err("Select each mapping only once".into()); }
        selected.push(key.to_owned());
    }
    if serde_json::to_vec(&selected).map_err(|_|"Invalid case mapping keys")?.len()>8192 {
        return Err("Selected case mappings exceed 8 KiB".into());
    }
    Ok(selected)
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
    if matches!(op.as_str(), "restore_login" | "remember_login") {
        return tauri::async_runtime::spawn_blocking(move || {
            if op == "restore_login" {
                restore_login(&root, &project)
            } else {
                remember_login(&root, &project, &token)
            }
        })
        .await
        .map_err(|_| "Could not access the device keyring")?;
    }
    let mut db = open(&root, &project)?;
    if op == "configured" {
        return configured(&db);
    }
    if matches!(op.as_str(), "identity_status" | "identity_signup" | "identity_login" | "identity_link" | "identity_links") {
        let result = identity_command(&mut db, &project, &token, &op, &data).await?;
        if op == "identity_login" && result["token"].as_str().is_some_and(|token| !token.is_empty()) {
            clear_saved_login(&db)?;
        }
        return Ok(result);
    }
    if op == "login" {
        let session = login(&mut db, &project, &data, false)?;
        if session["token"].is_string() {
            clear_saved_login(&db)?;
        }
        return Ok(session);
    }
    let role = authorize(&db, &project, &token).inspect_err(|reason| {
        audit_denial(&db, &token, &op, crate::rbac::Channel::Desktop, reason);
    })?;
    if op == "logout" {
        forget_login(&db, &token)?;
        logout(&token)?;
        return Ok(json!(true));
    }
    if op == "session_resume" { return resume(&db, &project, &token); }
    if op == "switch_role" { return switch_role(&db, &project, &token, &data); }
    check_project_access(&role, &op).inspect_err(|reason| {
        audit_denial(&db, &token, &op, crate::rbac::Channel::Desktop, reason);
    })?;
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
        if !crate::rbac::is_lead(&role) {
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
        let accounts_root = root.clone();
        return tauri::async_runtime::spawn_blocking(move || {
            crate::host::control(accounts_root, folder, &op, token)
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
    if op == "audit" {
        return audit_entries(&db);
    }
    if op == "access" {
        return access(&db, &token, crate::rbac::Channel::Desktop);
    }
    if op == "setup" && role == "personal" {
        return login(&mut db, &project, &data, true);
    }
    if matches!(
        op.as_str(),
        "accounts"
            | "add_account"
            | "remove_account"
            | "add_member"
            | "set_role"
            | "delegate_lead"
            | "clear_delegation"
    ) {
        require_member_admin(&db, &project, &token)?;
        let result = accounts(&mut db, &role, &op, &data)
            .inspect_err(|reason| audit_denial(&db, &token, &op, crate::rbac::Channel::Desktop, reason))?;
        if op != "accounts" { audit_action(&db, &token, &op, crate::rbac::Channel::Desktop, true, "")?; }
        return Ok(result);
    }
    let directory = data_dir(&db)?.join("attachments");
    match op.as_str() {
        "assurance" => return perform_assurance(&mut db, &root, &project, &token, &data),
        "closure_backup_export" | "closure_backup_verify" => {
            if !crate::rbac::is_lead(&role) {
                return Err("Encrypted backup export requires a QA Lead session".into());
            }
            return if op == "closure_backup_export" {
                closure_backup::export(&app, &mut db, &project, &token, &data).await
            } else {
                closure_backup::verify(&app, &mut db, &project, &token).await
            };
        }
        "mcp_setup" => return mcp_setup(data_dir(&db)?),
        "mcp_status" | "mcp_issue" | "mcp_revoke" | "ci_issue" | "ci_revoke" => {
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
        "automation_scan" | "automation_open" => {
            if !crate::rbac::is_tester(&role) {
                return Err("Script discovery is available to project testers".into());
            }
            let folder = data_dir(&db)?;
            return if op == "automation_scan" { automation::scan(folder) } else { automation::open(folder,&data) };
        }
        "environment_event" => return Err("Run the check from the Environment screen.".into()),
        "environment_probe" | "environment_inspect" | "import_preview" | "source_reports" | "report_artifacts" => {
            if !crate::rbac::is_tester(&role) {
                return Err("Requires a tester session".into());
            }
            if op == "source_reports" { return import_review::sources(&db); }
            if op == "report_artifacts" {
                let id = data["id"].as_i64().ok_or("Choose a source report")?;
                return Ok(json!(import_review::artifacts(&db,id)?.into_iter().enumerate().map(|(index,item)|
                    json!({"index":index,"name":item.name,"mime":item.mime,"bytes":item.content.len()})).collect::<Vec<_>>()));
            }
            let state=live(&db)?;
            if op == "environment_inspect" { return environment::inspect(&state,&data).await; }
            if data["version"] != state["version"] { return Err("Workspace changed. Reload and try again.".into()); }
            if op == "import_preview" {
                let Some(raw)=choose_report(&app,&project).await? else { return Ok(Value::Null) };
                authorize(&db,&project,&token)?;
                return import_review::review(&mut db,&import_owner(&role,&token),field(&data,"format")?,&raw,&data["version"]);
            }
            let mut result=environment::probe(&state,&data).await?;
            authorize(&db,&project,&token)?;
            result["version"]=data["version"].clone();
            perform(&mut db,&root,&project,&role,"environment_event",&result)?;
            return Ok(result);
        }
        "local_ci" => return local_ci::inspect(data_dir(&db)?),
        "runner_images" | "runner_status" | "runner_device_status" | "runner_pin" | "runner_unpin" => {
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
        | "download_source_report"
        | "download_report_artifact"
        | "export_evidence_bundle"
        | "paste_evidence"
        | "unused_attachments"
        | "delete_unused_attachments"
        | "import_requirements_file"
        | "import_case_file"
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
        crate::domain::check_execution(&state)?;
        data = http_client::execute(&state, &role, &data).await?;
        authorize(&db, &project, &token)?;
    }
    if action == "import" {
        let state = live(&db)?;
        if !crate::domain::execution_ready(&state) || (role != "personal" && state["approved"] != true) {
            return Err("Confirm readiness first".into());
        }
        crate::domain::check_execution(&state)?;
        if data.get("previewId").is_some() {
            let raw = import_review::content(&db,&import_owner(&role,&token),field(&data,"previewId")?,&state["version"],field(&data,"format")?)?;
            data["raw"]=json!(raw);
            data["retainReport"]=json!(true);
        } else {
            let Some(report) = choose_report(&app, &project).await? else {
                return Ok(json!("Import cancelled"));
            };
            authorize(&db, &project, &token)?;
            data["raw"] = json!(report);
            data["retainReport"]=json!(true);
        }
    }
    if matches!(action, "run" | "cancel") {
        if action == "cancel" {
            runner::cancel(&project)?;
            return Ok(json!("Cancellation requested"));
        }
        let state = live(&db)?;
        if !crate::domain::execution_ready(&state) || (role != "personal" && state["approved"] != true) || data["version"] != state["version"] {
            return Err("Confirm current readiness".into());
        }
        crate::domain::check_execution(&state)?;
        let profile = integrations::profile(&data)?;
        let selected_keys = selected_runner_keys(&state,&data)?;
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
            role.clone(),
            selected_keys.clone(),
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
        if !selected_keys.is_empty() {
            let items = crate::plugins::parse(&format,&raw)?;
            if items.iter().any(|item| !selected_keys.contains(&item.key)) ||
                selected_keys.iter().any(|key| !items.iter().any(|item| &item.key == key)) {
                return Err("Runner report did not match the selected case mappings".into());
            }
        }
        let context = data;
        data = json!({"raw":raw,"format":format,"receipt":format!("runner-J{job}"),"version":state["version"],"retainReport":true});
        for key in ["runId", "environmentId", "deviceId"] {
            if let Some(value) = context.get(key) { data[key] = value.clone(); }
        }
        action = "import";
    }
    let result = if matches!(action, "risk_accept" | "risk_endorse" | "closure_settings" | "closure_approval" | "sign") {
        perform_account(&mut db, &root, &project, &token, action, &data)
    } else {
        perform_account(&mut db, &root, &project, &token, action, &data)
    };
    if let Err(reason) = &result {
        audit_denial(&db, &token, action, crate::rbac::Channel::Desktop, reason);
    }
    result
}
