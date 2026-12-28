use super::*;
use rusqlite::Connection;

pub(super) fn profile(data: &Value) -> Result<String> {
    let name = field(data, "profile")?;
    runner::adapter(name)?;
    Ok(name.to_owned())
}

pub(super) async fn configure(
    app: &tauri::AppHandle,
    db: &mut Connection,
    project: &str,
    token: &str,
    role: &str,
    op: &str,
    data: &Value,
) -> Result<Value> {
    if matches!(op, "runner_status" | "runner_device_status") {
        return runner::status(project.into(), profile(data)?, role.into(), op == "runner_device_status").await;
    }
    if !crate::rbac::can_manage_runner_images(role) {
        return Err("Managing device runner images requires a personal or installation owner session.".into());
    }
    if op == "runner_images" {
        return runner::images().await;
    }
    let profile = profile(data)?;
    let image = match op {
        "runner_pin" => {
            let id = field(data, "image")?;
            if id.len() != 64 || !id.bytes().all(|b| b.is_ascii_hexdigit()) {
                return Err("Enter a full image ID.".into());
            }
            Some(id.to_owned())
        }
        "runner_unpin" => None,
        _ => return Err("Unknown runner action.".into()),
    };
    let (name, _) = runner::adapter(&profile)?;
    let question = match &image {
        Some(id) => format!(
            "Trust this {name} image across eligible projects on this device?\n\n{id}\n\nOnly approve images you have verified."
        ),
        None => format!("Remove the device-wide {name} pin? Older personal pins for this runner will also stop being used. The image remains installed."),
    };
    let dialog = app
        .dialog()
        .message(question)
        .title("Tools & Integrations")
        .buttons(tauri_plugin_dialog::MessageDialogButtons::OkCancel);
    if !tauri::async_runtime::spawn_blocking(move || dialog.blocking_show())
        .await
        .map_err(|_| "Cannot open confirmation.")?
    {
        return Ok(Value::Null);
    }
    let role = authorize(db, project, token)?;
    if !crate::rbac::can_manage_runner_images(&role) {
        return Err("Your session can no longer manage device runner images.".into());
    }
    match image {
        Some(id) => runner::pin(project.into(), profile, role, id).await,
        None => runner::unpin(project.into(), profile, role).await,
    }
}
