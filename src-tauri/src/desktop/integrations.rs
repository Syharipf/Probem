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
    let personal = role == "personal";
    if op == "runner_status" {
        return runner::status(project.into(), profile(data)?, personal).await;
    }
    if !personal {
        return Err("Only personal projects can manage local runner images.".into());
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
            "Trust this {name} image for this project?\n\n{id}\n\nOnly approve images you have verified."
        ),
        None => format!("Remove the {name} pin for this project? The image remains installed."),
    };
    let dialog = app
        .dialog()
        .message(question)
        .title("Project integrations")
        .buttons(tauri_plugin_dialog::MessageDialogButtons::OkCancel);
    if !tauri::async_runtime::spawn_blocking(move || dialog.blocking_show())
        .await
        .map_err(|_| "Cannot open confirmation.")?
    {
        return Ok(Value::Null);
    }
    if authorize(db, project, token)? != "personal" {
        return Err("Reopen this personal project.".into());
    }
    match image {
        Some(id) => runner::pin(project.into(), profile, id).await,
        None => runner::unpin(project.into(), profile).await,
    }
}
