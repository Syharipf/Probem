//! Trusted image pins live outside the portable project. Never read executable
//! configuration from an opened project, its database, or imported reports.
use super::{podman, profile_format, UNAVAILABLE};
use serde_json::{json, Value};
use std::{fs, path::Path};

const MISSING: &str = "No approved image available for this runner.";
const UNSAFE: &str = "Runner pin or directory has unsafe ownership, permissions or type.";
const INVALID: &str = "Provide the full 64-character hexadecimal image ID without a prefix.";

fn digest(value: &str) -> Result<String, String> {
    let id = value.trim();
    if id.len() != 64 || !id.bytes().all(|b| b.is_ascii_hexdigit()) {
        return Err(INVALID.into());
    }
    Ok(id.to_ascii_lowercase())
}

fn installed(id: &str) -> Result<(), String> {
    match podman(true)
        .args(["image", "exists", id])
        .status()
        .ok()
        .and_then(|s| s.code())
    {
        Some(0) => Ok(()),
        Some(1) => Err("Image not installed in local Podman storage.".into()),
        _ => Err("Cannot verify local Podman storage. Check Podman and GNU timeout.".into()),
    }
}

pub(super) fn supports_case_selection(id: &str) -> bool {
    podman(true)
        .args(["image", "inspect", "--format", "{{index .Config.Labels \"io.probem.case-selection\"}}", id])
        .stdout(std::process::Stdio::piped())
        .output().is_ok_and(|output| output.status.success() && output.stdout.strip_suffix(b"\n") == Some(b"v1"))
}

enum Action {
    Status,
    DeviceStatus,
    Pin(String),
    Unpin,
}

#[cfg(target_os = "linux")]
mod linux {
    use super::*;
    use std::{
        io::{ErrorKind, Write},
        os::unix::fs::{MetadataExt, OpenOptionsExt},
        path::PathBuf,
    };

    fn owner() -> Result<u32, String> {
        let uid = fs::metadata("/proc/self").map_err(|_| UNAVAILABLE)?.uid();
        if uid == 0 {
            return Err("Run Probem as a non-root user.".into());
        }
        Ok(uid)
    }

    // A missing administrator pin is distinct from a corrupt or inaccessible one.
    fn inspect(path: &Path, uid: u32, file: bool) -> Result<bool, String> {
        let m = match fs::symlink_metadata(path) {
            Err(e) if e.kind() == ErrorKind::NotFound => return Ok(false),
            Err(_) => return Err(UNSAFE.into()),
            Ok(m) => m,
        };
        if m.uid() != uid
            || m.mode() & 0o022 != 0
            || (if file {
                !m.is_file() || m.nlink() != 1 || m.len() > 65
            } else {
                !m.is_dir()
            })
        {
            return Err(UNSAFE.into());
        }
        Ok(true)
    }

    fn validate_dirs(dir: &Path, uid: u32) -> Result<bool, String> {
        if !dir.is_absolute()
            || dir
                .components()
                .any(|c| matches!(c, std::path::Component::ParentDir))
        {
            return Err(UNSAFE.into());
        }
        let mut prefix = PathBuf::new();
        for component in dir.components() {
            prefix.push(component);
            let owner = if prefix == dir {
                uid
            } else {
                match fs::symlink_metadata(&prefix) {
                    Err(e) if e.kind() == ErrorKind::NotFound => return Ok(false),
                    Ok(m) if m.uid() == 0 => 0,
                    _ => uid,
                }
            };
            if !inspect(&prefix, owner, false)? {
                return Ok(false);
            }
        }
        Ok(true)
    }

    fn personal_dir(uid: u32, create: bool) -> Result<PathBuf, String> {
        let mut path = PathBuf::from(std::env::var_os("HOME").ok_or(UNAVAILABLE)?);
        if !validate_dirs(&path, uid)? {
            return Err(UNSAFE.into());
        }
        for segment in [".config", "probem", "runners"] {
            path.push(segment);
            if !inspect(&path, uid, false)? && create {
                use std::os::unix::fs::DirBuilderExt;
                fs::DirBuilder::new()
                    .mode(0o700)
                    .create(&path)
                    .map_err(|_| "Cannot create private runner settings.")?;
            }
        }
        Ok(path)
    }

    fn read_pin_file(path: &Path, uid: u32) -> Result<Option<String>, String> {
        if !inspect(path, uid, true)? {
            return Ok(None);
        }
        fs::read_to_string(path).map(Some).map_err(|_| INVALID.into())
    }

    fn read_pin(path: &Path, uid: u32) -> Result<Option<String>, String> {
        read_pin_file(path, uid)?.as_deref().map(digest).transpose()
    }

    fn save(path: &Path, id: &str) -> Result<(), String> {
        let temp = path.with_file_name(uuid::Uuid::new_v4().to_string());
        let mut file = fs::OpenOptions::new()
            .write(true)
            .create_new(true)
            .mode(0o600)
            .open(&temp)
            .map_err(|_| "Cannot write runner settings.")?;
        if writeln!(file, "{id}")
            .and_then(|_| file.sync_all())
            .and_then(|_| fs::rename(&temp, path))
            .is_err()
        {
            let _ = fs::remove_file(temp);
            return Err("Cannot save runner settings.".into());
        }
        Ok(())
    }

    pub(super) fn resolve(
        project: &str,
        profile: &str,
        role: &str,
        action: Action,
    ) -> Result<Option<(String, &'static str)>, String> {
        let uid = owner()?;
        let legacy_name = format!("{project}-{profile}.sha256");
        if matches!(action, Action::Status) {
            let admin = Path::new("/etc/axiom/runners");
            if validate_dirs(admin, 0)? {
                if let Some(id) = read_pin(&admin.join(&legacy_name), 0)? {
                    return Ok(Some((id, "administrator")));
                }
            }
        }
        if !crate::rbac::can_manage_runner_images(role) {
            return Ok(None);
        }
        let dir = personal_dir(uid, matches!(action, Action::Pin(_) | Action::Unpin))?;
        let path = dir.join(format!("{profile}.sha256"));
        match action {
            Action::Status | Action::DeviceStatus => {
                if let Some(value) = read_pin_file(&path, uid)? {
                    // An explicit removal disables the legacy fallback.
                    return if value == "\n" { Ok(None) } else {
                        digest(&value).map(|id| Some((id, "device")))
                    };
                }
                if matches!(action, Action::Status) && role == "personal" {
                    return Ok(read_pin(&dir.join(legacy_name), uid)?.map(|id| (id, "personal")));
                }
                Ok(None)
            }
            Action::Pin(value) => {
                let id = digest(&value)?;
                installed(&id)?;
                inspect(&path, uid, true)?;
                save(&path, &id)?;
                Ok(Some((id, "device")))
            }
            Action::Unpin => {
                inspect(&path, uid, true)?;
                save(&path, "")?;
                Ok(None)
            }
        }
    }

    #[cfg(test)]
    mod tests {
        use super::*;
        #[test]
        fn private_pins_reject_symlinks_and_shared_writes() {
            use std::os::unix::fs::{symlink, PermissionsExt};
            let dir = tempfile::tempdir().unwrap();
            let uid = fs::metadata(dir.path()).unwrap().uid();
            let path = dir.path().join("pin");
            assert_eq!(read_pin(&path, uid).unwrap(), None);
            let id = "ab".repeat(32);
            save(&path, &id).unwrap();
            assert_eq!(read_pin(&path, uid).unwrap(), Some(id));
            assert!(read_pin(&path, uid + 1).is_err());
            let link = dir.path().join("other");
            symlink(&path, &link).unwrap();
            assert!(read_pin(&link, uid).is_err());
            fs::set_permissions(&path, fs::Permissions::from_mode(0o666)).unwrap();
            assert!(read_pin(&path, uid).is_err());
        }
    }
}

#[cfg(target_os = "linux")]
use linux::resolve;

#[cfg(not(target_os = "linux"))]
fn resolve(_: &str, _: &str, _: &str, _: Action) -> Result<Option<(String, &'static str)>, String> {
    Err("Local runs require Linux with rootless Podman.".into())
}

pub(super) fn image(project: &str, profile: &str, role: &str) -> Result<String, String> {
    let (id, _) = resolve(project, profile, role, Action::Status)?.ok_or(MISSING)?;
    installed(&id)?;
    Ok(id)
}

async fn configure(
    project: String,
    profile: String,
    role: String,
    action: Action,
) -> Result<Value, String> {
    profile_format(&project, &profile)?;
    tauri::async_runtime::spawn_blocking(move || {
        let Some((id, source)) = resolve(&project, &profile, &role, action)? else {
            return Ok(json!({
                "ready": false,
                "message": MISSING,
                "pin": "",
                "source": "none"
            }));
        };
        let available = installed(&id);
        let case_selection = available.is_ok() && supports_case_selection(&id);
        Ok(json!({
            "ready": available.is_ok(),
            "message": available.err().unwrap_or_else(||"Pinned image available locally.".into()),
            "pin": id,
            "source": source,
            "caseSelection": case_selection
        }))
    })
    .await
    .map_err(|_| UNAVAILABLE)?
}

pub async fn status(
    project: String, profile: String, role: String, device_only: bool,
) -> Result<Value, String> {
    let action = if device_only { Action::DeviceStatus } else { Action::Status };
    configure(project, profile, role, action).await
}
pub async fn pin(project: String, profile: String, role: String, image: String) -> Result<Value, String> {
    configure(project, profile, role, Action::Pin(image)).await
}
pub async fn unpin(project: String, profile: String, role: String) -> Result<Value, String> {
    configure(project, profile, role, Action::Unpin).await
}

#[test]
fn only_full_ids() {
    assert!(digest("latest").is_err());
    assert!(digest(&"g".repeat(64)).is_err());
    assert_eq!(digest(&"A".repeat(64)).unwrap(), "a".repeat(64));
}

const LIST_LIMIT: usize = 512 * 1024;
const MAX_IMAGES: usize = 256;

fn image_rows(raw: &[u8]) -> Result<Value, String> {
    if raw.len() > LIST_LIMIT {
        return Err("Local image list exceeds 512 KiB. Enter an image ID manually.".into());
    }
    let text = std::str::from_utf8(raw).map_err(|_| "Invalid local image list.")?;
    let mut rows = Vec::new();
    for line in text.lines() {
        let Some((id, name)) = line.split_once(' ') else {
            continue;
        };
        if name.is_empty()
            || name.len() > 384
            || name.contains("<none>")
            || !name.bytes().all(|b| b.is_ascii_graphic())
        {
            continue;
        }
        let Ok(id) = digest(id.strip_prefix("sha256:").unwrap_or(id)) else {
            continue;
        };
        rows.push(json!({"name":name,"id":id}));
        if rows.len() == MAX_IMAGES {
            break;
        }
    }
    Ok(Value::Array(rows))
}

pub async fn images() -> Result<Value, String> {
    use std::{io::Read, process::Stdio};
    tauri::async_runtime::spawn_blocking(|| {
        let mut child = podman(true)
            .args([
                "images",
                "--no-trunc",
                "--format",
                "{{.ID}} {{.Repository}}:{{.Tag}}",
            ])
            .stdout(Stdio::piped())
            .spawn()
            .map_err(|_| UNAVAILABLE)?;
        let mut bytes = Vec::new();
        let read = child
            .stdout
            .take()
            .expect("piped stdout")
            .take((LIST_LIMIT + 1) as u64)
            .read_to_end(&mut bytes);
        let status = child.wait().map_err(|_| UNAVAILABLE)?;
        read.map_err(|_| "Cannot read local image list.")?;
        let rows = image_rows(&bytes)?;
        if !status.success() {
            return Err("Cannot list local Podman images.".into());
        }
        Ok(rows)
    })
    .await
    .map_err(|_| UNAVAILABLE)?
}

#[test]
fn bounded_image_picker() {
    let id = "a".repeat(64);
    let row = format!("sha256:{id} localhost/test:v1\n");
    let data = format!(
        "{id} <none>:<none>\ninvalid repo:v2\n{id} {}\n{row}",
        "x".repeat(385)
    );
    assert_eq!(
        image_rows(data.as_bytes()).unwrap(),
        json!([{"name":"localhost/test:v1","id":id}])
    );
    assert_eq!(
        image_rows(row.repeat(MAX_IMAGES + 1).as_bytes())
            .unwrap()
            .as_array()
            .unwrap()
            .len(),
        MAX_IMAGES
    );
    assert!(image_rows(&vec![0; LIST_LIMIT + 1]).is_err());
}
