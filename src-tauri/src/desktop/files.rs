mod sheet;
use super::*;
use rusqlite::Connection;
use std::{
    fs,
    io::Write,
    path::{Path, PathBuf},
};

use std::{sync::Mutex, time::Instant};
use tauri::{DragDropEvent, Emitter, WindowEvent};

// Only the last native drop can be consumed. The webview never supplies a path.
static DROPPED: Mutex<Option<(String, Instant, PathBuf)>> = Mutex::new(None);
pub(crate) fn on_drop(window: &tauri::Window, event: &WindowEvent) {
    if let WindowEvent::DragDrop(DragDropEvent::Drop { paths, position }) = event {
        let key = uuid::Uuid::new_v4().to_string();
        if let Ok(mut pending) = DROPPED.lock() {
            *pending = match paths.as_slice() {
                [path] => Some((key.clone(), Instant::now(), path.clone())),
                _ => None,
            };
        }
        let _ = window.emit(
            "requirement-drop",
            json!({"key":key,"count":paths.len(),"x":position.x,"y":position.y}),
        );
    }
}
fn take_drop(key: &str) -> Result<PathBuf> {
    DROPPED
        .lock()
        .map_err(|_| INVALID)?
        .take()
        .filter(|(id, at, _)| id == key && at.elapsed().as_secs() < 5)
        .map(|(_, _, path)| path)
        .ok_or(INVALID.into())
}
const ATTACHMENT_LIMIT: u64 = 10 * 1024 * 1024;
const IMPORT_LIMIT: u64 = 4 * 1024 * 1024;
const INVALID: &str = "Invalid attachment.";

fn image_type(bytes: &[u8]) -> Option<&'static str> {
    if bytes.starts_with(b"\x89PNG\r\n\x1a\n") {
        Some("image/png")
    } else if bytes.starts_with(&[255, 216, 255]) {
        Some("image/jpeg")
    } else if bytes.starts_with(b"GIF87a") || bytes.starts_with(b"GIF89a") {
        Some("image/gif")
    } else if bytes.starts_with(b"RIFF") && bytes.get(8..12) == Some(b"WEBP") {
        Some("image/webp")
    } else {
        None
    }
}

fn safe_name(name: &str) -> bool {
    !name.trim().is_empty()
        && name.len() <= 160
        && !name.contains(['/', '\\', ':'])
        && !name.ends_with([' ', '.'])
        && !name.chars().any(char::is_control)
}

fn attachment_path(directory: &Path, id: &str) -> Result<PathBuf> {
    let (key, name) = id.split_once('-').ok_or(INVALID)?;
    if key.len() != 32 || !key.bytes().all(|b| b.is_ascii_hexdigit()) || !safe_name(name) {
        return Err(INVALID.into());
    }
    let file = directory.join(id);
    if directory.is_symlink() || file.is_symlink() || !file.is_file() {
        return Err(INVALID.into());
    }
    Ok(file)
}

pub(super) fn validate(directory: &Path, input: &Value) -> Result<()> {
    if let Some(ids) = input["attachments"].as_array() {
        for id in ids {
            attachment_path(directory, id.as_str().ok_or(INVALID)?)?;
        }
    }
    Ok(())
}
fn read_file(path: &Path, limit: u64) -> Result<Vec<u8>> {
    if !path.is_file() || path.is_symlink() {
        return Err("Choose a regular file.".into());
    }
    let mut buf = Vec::new();
    fs::File::open(path)
        .and_then(|file| file.take(limit + 1).read_to_end(&mut buf))
        .map_err(|_| "Could not read file.")?;
    if buf.len() as u64 > limit {
        return Err(format!("File exceeds {} MiB.", limit / 1024 / 1024));
    }
    Ok(buf)
}
fn save(path: &Path, bytes: &[u8]) -> Result<()> {
    let mut file =
        fs::File::create_new(path).map_err(|_| "Choose a new file in a writable folder.")?;
    if file.write_all(bytes).and_then(|_| file.sync_all()).is_err() {
        drop(file);
        let _ = fs::remove_file(path);
        return Err("Could not save file.".into());
    }
    Ok(())
}
fn attach(directory: &Path, path: &Path) -> Result<Value> {
    let name = path
        .file_name()
        .and_then(|n| n.to_str())
        .filter(|n| safe_name(n))
        .ok_or("Choose a shorter filename without special characters.")?;
    let bytes = read_file(path, ATTACHMENT_LIMIT)?;
    store_attachment(directory, name, &bytes)
}
fn store_attachment(directory: &Path, name: &str, bytes: &[u8]) -> Result<Value> {
    if !safe_name(name) || bytes.len() as u64 > ATTACHMENT_LIMIT {
        return Err(INVALID.into());
    }
    fs::create_dir_all(directory).map_err(|_| "Cannot create attachment directory.")?;
    if directory.is_symlink() {
        return Err(INVALID.into());
    }
    let id = format!("{}-{name}", uuid::Uuid::new_v4().simple());
    save(&directory.join(&id), bytes)?;
    Ok(json!(id))
}
pub(super) struct FileAction<'a> {
    pub db: &'a mut Connection,
    pub project: &'a str,
    pub token: &'a str,
    pub directory: &'a Path,
}
impl FileAction<'_> {
    pub async fn run(self, app: &tauri::AppHandle, op: &str, input: &Value) -> Result<Value> {
        let role = authorize(self.db, self.project, self.token)?;
        let mut dialog = app.dialog().file();
        let mut output = None;
        match op {
            "attach_requirement" | "import_requirements_file" => {
                if role != "personal"
                    && (!matches!(role.as_str(), "lead" | "tester")
                        || live(self.db)?["approved"] == true)
                {
                    return Err("Requires an editable workspace.".into());
                }
                if op == "attach_requirement" && input.get("drop").is_some() {
                    let path = take_drop(field(input, "drop")?)?;
                    let result = attach(self.directory, &path)?;
                    log(self.db, &role, op, "")?;
                    return Ok(result);
                }
                if op == "import_requirements_file" {
                    dialog = dialog.add_filter("Requirements", &["csv", "xlsx"])
                }
            }
            "attach_finding" => {
                if !matches!(role.as_str(), "personal" | "tester" | "lead") {
                    return Err("Only testers and QA leads can attach evidence.".into());
                }
            }
            "preview_attachment" => {
                use base64::Engine;
                let path = attachment_path(self.directory, field(input, "attachment")?)?;
                let bytes = read_file(&path, ATTACHMENT_LIMIT)?;
                let mime =
                    image_type(&bytes).ok_or("Preview supports PNG, JPEG, GIF and WebP images.")?;
                return Ok(json!(format!(
                    "data:{mime};base64,{}",
                    base64::engine::general_purpose::STANDARD.encode(bytes)
                )));
            }
            "download_attachment" => {
                let id = field(input, "attachment")?;
                let file = attachment_path(self.directory, id)?;
                dialog = dialog.set_file_name(&id[33..]);
                output = Some(read_file(&file, ATTACHMENT_LIMIT)?);
            }
            "download_stage" => {
                let name = field(input, "filename")?;
                let extension = if name.ends_with(".pdf") {
                    "pdf"
                } else if name.ends_with(".json") {
                    "json"
                } else {
                    return Err("Choose PDF or JSON.".into());
                };
                if !safe_name(name)
                    || !name
                        .bytes()
                        .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'-' | b'.'))
                {
                    return Err("Invalid document name.".into());
                }
                let contents = input["contents"]
                    .as_str()
                    .filter(|v| !v.is_empty() && v.len() <= 96 * 1024 * 1024)
                    .ok_or("Document must be between 1 byte and 96 MiB.")?;
                dialog = dialog
                    .add_filter("STLC document", &[extension])
                    .set_file_name(name);
                if let Some(dir) = self.directory.parent().filter(|d| d.ends_with(".probem")) {
                    dialog = dialog.set_directory(dir.join("reports"));
                }
                output = Some(stage_bytes(extension, contents)?);
            }
            "export_requirements_file" => {
                let format = field(input, "format")?;
                output = Some(sheet::export(&live(self.db)?, input, format)?);
                dialog = dialog.set_file_name(format!("requirements.{format}"));
            }
            _ => return Err("Unknown file command".into()),
        }
        let saving = output.is_some();
        let choice = tauri::async_runtime::spawn_blocking(move || {
            if saving {
                dialog.blocking_save_file()
            } else {
                dialog.blocking_pick_file()
            }
        })
        .await
        .map_err(|_| "Could not open file picker.")?;
        let Some(choice) = choice else {
            return Ok(Value::Null);
        };
        authorize(self.db, self.project, self.token)?;
        let path = choice.into_path().map_err(|_| "Choose a local file.")?;
        let result = if let Some(bytes) = output {
            if op == "download_stage" {
                let ext = field(input, "filename")?
                    .rsplit('.')
                    .next()
                    .unwrap_or_default();
                let path = if path.extension().is_none() {
                    path.with_extension(ext)
                } else {
                    path
                };
                if path.extension().and_then(|v| v.to_str()) != Some(ext) {
                    return Err("Keep the selected PDF or JSON extension.".into());
                }
                save(&path, &bytes)?;
                json!(path.display().to_string())
            } else {
                save(&path, &bytes)?;
                json!("File saved")
            }
        } else if matches!(op, "attach_requirement" | "attach_finding") {
            attach(self.directory, &path)?
        } else {
            let extension = path
                .extension()
                .and_then(|e| e.to_str())
                .unwrap_or_default()
                .to_ascii_lowercase();
            sheet::import(&read_file(&path, IMPORT_LIMIT)?, &extension)?
        };
        log(self.db, &role, op, "")?;
        Ok(result)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn preview_recognizes_raster_headers_only() {
        assert_eq!(image_type(b"\x89PNG\r\n\x1a\n"), Some("image/png"));
        assert_eq!(image_type(b"\xff\xd8\xff"), Some("image/jpeg"));
        assert_eq!(image_type(b"GIF89a"), Some("image/gif"));
        assert_eq!(image_type(b"RIFF1234WEBP"), Some("image/webp"));
        assert_eq!(image_type(b"<svg></svg>"), None);
        assert_eq!(image_type(b"<html>"), None);
    }

    #[test]
    fn dropped_files_are_scoped_and_checked() {
        let tmp = tempfile::tempdir().unwrap();
        let path = tmp.path().join("attachments");
        assert!(store_attachment(&path, "../outside", b"x").is_err());
        assert!(store_attachment(&path, "huge", &vec![0; ATTACHMENT_LIMIT as usize + 1]).is_err());
        let id = store_attachment(&path, "plan.txt", b"test").unwrap();
        assert_eq!(
            fs::read(attachment_path(&path, id.as_str().unwrap()).unwrap()).unwrap(),
            b"test"
        );
    }

    #[test]
    fn project_copy_rejects_escape_and_overwrite() {
        let root = tempfile::tempdir().unwrap();
        let dir = root.path().join("A");
        let source = root.path().join("test.txt");
        save(&source, b"OK").unwrap();
        assert!(save(&source, b"changed").is_err());
        let token = attach(&dir, &source).unwrap();
        let id = token.as_str().unwrap();
        assert_eq!(
            read_file(&attachment_path(&dir, id).unwrap(), 2).unwrap(),
            b"OK"
        );
        assert!(attachment_path(&dir, &format!("{}-../test.txt", &id[..32])).is_err());
        assert!(attachment_path(&root.path().join("B"), id).is_err());
        assert!(read_file(&source, 1).is_err());
    }
}

fn stage_bytes(extension: &str, contents: &str) -> Result<Vec<u8>> {
    use base64::Engine;
    match extension {
        "pdf" => {
            let bytes = base64::engine::general_purpose::STANDARD
                .decode(contents)
                .map_err(|_| "Invalid PDF encoding.")?;
            if !bytes.starts_with(b"%PDF-")
                || !bytes.ends_with(b"%%EOF\n") && !bytes.ends_with(b"%%EOF")
            {
                return Err("Incomplete PDF document.".into());
            }
            Ok(bytes)
        }
        "json" => {
            serde_json::from_str::<serde::de::IgnoredAny>(contents)
                .map_err(|_| "Invalid JSON document.")?;
            Ok(contents.as_bytes().to_vec())
        }
        _ => Err("Choose PDF or JSON.".into()),
    }
}

#[test]
fn validates_stage_file_format() {
    assert!(stage_bytes("json", "{}").is_ok());
    assert!(stage_bytes("json", "{").is_err());
    assert!(stage_bytes("pdf", "bad data").is_err());
    assert!(stage_bytes("pdf", "JVBERi0=").is_err());
    assert!(stage_bytes("html", "{}").is_err());
}
