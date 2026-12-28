mod cleanup;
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

fn evidence_bundle(db: &Connection, directory: &Path, state: &Value, id: &str, include_attachments: bool) -> Result<Vec<u8>> {
    let run=state["testRuns"].as_array().and_then(|runs|runs.iter().find(|run|run["id"]==id))
        .ok_or("Choose an existing test run")?;
    let attempts=state["attempts"].as_array().into_iter().flatten().filter(|attempt|attempt["runId"]==id);
    let mut zip=zip::ZipWriter::new(std::io::Cursor::new(Vec::new()));
    let options=zip::write::SimpleFileOptions::default().compression_method(zip::CompressionMethod::Deflated);
    let archive_error=|_| "Cannot create the run evidence ZIP";
    let mut seen=std::collections::HashSet::<String>::new();
    let mut reports=std::collections::HashSet::<i64>::new();
    let mut bytes=0usize;
    let mut rows=Vec::new();
    for attempt in attempts {
        let text=|key| crate::domain::evidence::safe_text(attempt[key].as_str().unwrap_or_default());
        let attachments=attempt["attachments"].as_array().into_iter().flatten().filter_map(Value::as_str);
        for id in attachments.filter(|_| include_attachments) {
            if !seen.insert(id.to_owned()) { continue; }
            let file=read_file(&attachment_path(directory,id)?,ATTACHMENT_LIMIT)?;
            bytes+=file.len();
            if bytes>64*1024*1024 { return Err("Run evidence exceeds 64 MiB".into()); }
            zip.start_file(format!("attachments/{id}"),options).map_err(archive_error)?;
            zip.write_all(&file).map_err(|_|"Cannot create the run evidence ZIP")?;
        }
        if let Some(job) = attempt["reportJob"].as_i64().filter(|job| include_attachments && reports.insert(*job)) {
            for artifact in crate::workspace::import_review::artifacts(db, job)? {
                bytes += artifact.content.len();
                if bytes > 64*1024*1024 { return Err("Run evidence exceeds 64 MiB".into()); }
                zip.start_file(format!("reports/{}", artifact.name),options).map_err(archive_error)?;
                zip.write_all(&artifact.content).map_err(|_|"Cannot create the run evidence ZIP")?;
            }
        }
        let corrections=attempt["corrections"].as_array().into_iter().flatten().map(|row| {
            let safe=|key| crate::domain::evidence::safe_text(row[key].as_str().unwrap_or_default());
            json!({"at":row["at"],"actor":row["actor"],"reason":safe("reason"),"text":safe("text"),
                "triage":row["triage"],"quarantine":row["quarantine"]})
        }).collect::<Vec<_>>();
        let steps=attempt["steps"].as_array().into_iter().flatten().map(|row| {
            json!({"index":row["index"],"status":row["status"],"note":crate::domain::evidence::safe_text(row["note"].as_str().unwrap_or_default())})
        }).collect::<Vec<_>>();
        rows.push(json!({"id":attempt["id"],"case":attempt["case"],"at":attempt["at"],"status":attempt["status"],
            "source":attempt["source"],"evidence":text("evidence"),"outcomeReason":text("outcomeReason"),
            "caseVersion":attempt["caseVersion"],"datasetId":attempt["datasetId"],"durationMs":attempt["durationMs"],
            "reportJob":attempt["reportJob"],"corrections":corrections,"steps":steps,
            "attachments":if include_attachments { attempt["attachments"].clone() } else { json!([]) }}));
    }
    if rows.is_empty() { return Err("No evidence in this run for the current revision".into()); }
    let manifest=json!({"format":"probem-run-evidence-v1","run":{"id":run["id"],"title":crate::domain::evidence::safe_text(run["title"].as_str().unwrap_or_default()),
        "build":run["build"],"revision":run["revision"],"status":run["status"]},
        "attachmentsIncluded":include_attachments,"attempts":rows});
    let content=serde_json::to_vec_pretty(&manifest).map_err(|_|"Cannot encode run evidence")?;
    if bytes+content.len()>64*1024*1024 { return Err("Run evidence exceeds 64 MiB".into()); }
    zip.start_file("evidence.json",options).map_err(archive_error)?;
    zip.write_all(&content).map_err(|_|"Cannot create the run evidence ZIP")?;
    Ok(zip.finish().map_err(archive_error)?.into_inner())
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
            "paste_evidence" => {
                use base64::Engine;
                if !matches!(role.as_str(),"personal"|"tester"|"lead") {
                    return Err("Requires a tester session".into());
                }
                let contents=input["contents"].as_str().filter(|v|v.len()<=14*1024*1024)
                    .ok_or("Screenshot must fit within 10 MiB")?;
                let bytes=base64::engine::general_purpose::STANDARD.decode(contents).map_err(|_|"Invalid screenshot")?;
                if image_type(&bytes)!=Some("image/png") { return Err("Paste a PNG screenshot".into()); }
                return store_attachment(self.directory,"clipboard.png",&bytes);
            }
            "download_source_report" => {
                if !matches!(role.as_str(),"personal"|"tester"|"lead") {
                    return Err("Requires a tester session".into());
                }
                let id=input["id"].as_i64().ok_or("Choose a source report")?;
                dialog=dialog.set_file_name(format!("report-J{id}.txt"));
                output=Some(crate::workspace::import_review::report(self.db,id)?.into_bytes());
            }
            "download_report_artifact" => {
                if !matches!(role.as_str(),"personal"|"tester"|"lead") { return Err("Requires a tester session".into()); }
                let id=input["id"].as_i64().ok_or("Choose a source report")?;
                let index=input["index"].as_u64().filter(|value| *value<12).ok_or("Choose a report attachment")?;
                let artifact=crate::workspace::import_review::artifacts(self.db,id)?.into_iter().nth(index as usize)
                    .ok_or("Report attachment is unavailable")?;
                dialog=dialog.set_file_name(artifact.name);
                output=Some(artifact.content);
            }
            "export_evidence_bundle" => {
                if !matches!(role.as_str(),"personal"|"tester"|"lead") {
                    return Err("Requires a tester session".into());
                }
                let run=field(input,"runId")?;
                let state=live(self.db)?;
                dialog=dialog.set_file_name("probem-run-evidence.zip").add_filter("Evidence ZIP",&["zip"]);
                output=Some(evidence_bundle(self.db,self.directory,&state,run,input["includeAttachments"]==true)?);
            }
            "unused_attachments" | "delete_unused_attachments" => {
                return cleanup::run(self, op, input)
            }
            "attach_requirement" | "import_requirements_file" | "import_case_file" => {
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
                } else if op == "import_case_file" {
                    dialog = dialog.add_filter("Test cases", &["csv", "xlsx"])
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
                if input["document"] == true {
                    if bytes.starts_with(b"%PDF-") {
                        return Ok(json!({"pdf": base64::engine::general_purpose::STANDARD.encode(bytes)}));
                    }
                    if image_type(&bytes).is_none() {
                        let text = std::str::from_utf8(&bytes)
                            .ok().filter(|text| !text.contains('\0'))
                            .ok_or("Cannot preview this file. Download it to open it.")?;
                        let end = text.floor_char_boundary(128 * 1024);
                        return Ok(json!({"text": &text[..end], "truncated": end < text.len()}));
                    }
                }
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
                let extension = if name == ".env.example" {
                    "example"
                } else if name.ends_with(".pdf") {
                    "pdf"
                } else if name.ends_with(".feature") {
                    "feature"
                } else if name.ends_with(".xlsx") {
                    "xlsx"
                } else if name.ends_with(".csv") {
                    "csv"
                } else if name.ends_with(".json") {
                    "json"
                } else {
                    return Err("Choose PDF, XLSX, CSV, JSON, a feature file or an environment template.".into());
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
                    return Err("Keep the selected document extension.".into());
                }
                save(&path, &bytes)?;
                json!(path.display().to_string())
            } else {
                save(&path, &bytes)?;
                json!("File saved")
            }
        } else if matches!(op, "attach_requirement" | "attach_finding") {
            attach(self.directory, &path)?
        } else if op == "import_case_file" {
            let extension = path
                .extension()
                .and_then(|e| e.to_str())
                .unwrap_or_default()
                .to_ascii_lowercase();
            json!(sheet::raw(&read_file(&path, IMPORT_LIMIT)?, &extension)?)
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
        "feature" if contents.starts_with("Feature:") && !contents.contains('\0') => {
            Ok(contents.as_bytes().to_vec())
        }
        "csv" if !contents.contains('\0') => Ok(contents.as_bytes().to_vec()),
        "example" => {
            if contents.is_empty() || contents.len() > 52_000 || !contents.lines().all(|line| {
                line.strip_suffix('=').is_some_and(|name| !name.is_empty() && name.len() <= 128
                    && name.bytes().enumerate().all(|(index, byte)| {
                        byte == b'_' || byte.is_ascii_alphabetic() || index > 0 && byte.is_ascii_digit()
                    }))
            }) {
                return Err("Environment templates contain names with empty values.".into());
            }
            Ok(contents.as_bytes().to_vec())
        }
        "xlsx" => {
            let rows: Vec<Vec<String>> = serde_json::from_str(contents).map_err(|_| "Invalid matrix rows")?;
            let width = rows.first().map_or(0, Vec::len);
            if !(1..=50).contains(&width) || rows.len() > 50_000
                || rows.iter().any(|row| row.len() != width || row.iter().any(|cell| cell.len() > 8192))
            {
                return Err("Invalid matrix dimensions or cell size".into());
            }
            let mut book = rust_xlsxwriter::Workbook::new();
            let sheet = book.add_worksheet();
            for (row, cells) in rows.iter().enumerate() {
                for (col, cell) in cells.iter().enumerate() {
                    sheet.write_string(row as u32, col as u16, cell).map_err(|_| "Cannot build traceability workbook")?;
                }
            }
            sheet.set_freeze_panes(1, 0).map_err(|_| "Cannot format matrix")?;
            book.save_to_buffer().map_err(|_| "Cannot write traceability workbook".into())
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
    assert!(stage_bytes("feature", "Feature: Login").is_ok());
    assert!(stage_bytes("feature", "invalid").is_err());
    assert!(stage_bytes("csv", "ID,Decision\r\n1,Resolved\r\n").is_ok());
    assert!(stage_bytes("example", "API_TOKEN=\nWORKSPACE_2=\n").is_ok());
    assert!(stage_bytes("example", "API_TOKEN=fixture\n").is_err());
    let matrix = stage_bytes("xlsx", r#"[["ID","Value"],["REQ-001","=1+1"]]"#).unwrap();
    assert!(matrix.starts_with(b"PK"));
    assert!(stage_bytes("xlsx", r#"[["ID"],["one","two"]]"#).is_err());
    assert!(stage_bytes("html", "{}").is_err());
}
