use crate::{
    domain::{field, Result},
    portable,
    workspace::{authorize, data_dir},
};
use rusqlite::Connection;
use serde_json::{json, Value};
use std::{
    fs::{self, DirBuilder, OpenOptions},
    io::Read,
    path::{Path, PathBuf},
    process::{Command, Stdio},
};
use tauri_plugin_dialog::DialogExt;

struct Stage(PathBuf);
impl Drop for Stage {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}

fn staging() -> Result<Stage> {
    let staging = std::env::temp_dir().join(format!("probem-export-{}", uuid::Uuid::new_v4()));
    let mut builder = DirBuilder::new();
    #[cfg(unix)]
    std::os::unix::fs::DirBuilderExt::mode(&mut builder, 0o700);
    builder
        .create(&staging)
        .map_err(|_| "Cannot stage encrypted backup")?;
    Ok(Stage(staging))
}

fn fingerprint(value: &str) -> Result<String> {
    let value: String = value.chars().filter(|ch| *ch != ' ').collect();
    if !matches!(value.len(), 40 | 64) || !value.bytes().all(|byte| byte.is_ascii_hexdigit()) {
        return Err(
            "Enter the full fingerprint of an encryption key in your local GPG keyring".into(),
        );
    }
    Ok(value)
}

fn encrypt(staging: &Path, output: &Path, recipient: &str, mut gpg: Command) -> Result<()> {
    let mut options = OpenOptions::new();
    options.write(true).create_new(true);
    #[cfg(unix)]
    std::os::unix::fs::OpenOptionsExt::mode(&mut options, 0o600);
    let file = options
        .open(output)
        .map_err(|_| "Choose a writable path that does not already exist")?;
    let result = (|| {
        let destination = file
            .try_clone()
            .map_err(|_| "Cannot open encrypted output")?;
        let mut tar = Command::new("tar")
            .env_remove("TAR_OPTIONS")
            .args(["-cf", "-", "-C"])
            .arg(staging)
            .arg(".probem")
            .stdin(Stdio::null())
            .stderr(Stdio::null())
            .stdout(Stdio::piped())
            .spawn()
            .map_err(|_| "Could not run tar. Install tar for encrypted backups.")?;
        let Some(archive) = tar.stdout.take() else {
            let _ = tar.kill();
            let _ = tar.wait();
            return Err("Could not read the backup archive".into());
        };
        let encrypted = gpg
            .args([
                "--no-options",
                "--batch",
                "--no-tty",
                "--no-auto-key-retrieve",
                "--auto-key-locate",
                "local",
                "--trust-model",
                "always",
                "--recipient",
                recipient,
                "--encrypt",
            ])
            .stdin(Stdio::from(archive))
            .stdout(Stdio::from(destination))
            .stderr(Stdio::null())
            .status();
        if !encrypted.as_ref().is_ok_and(|status| status.success()) {
            let _ = tar.kill();
        }
        let archived = tar
            .wait()
            .map_err(|_| "Could not finish the backup archive")?;
        if !encrypted
            .map_err(|_| "Could not run GPG. Install GnuPG for encrypted backups.")?
            .success()
        {
            return Err("GPG could not encrypt the backup. Check that this fingerprint has a usable encryption key in your local keyring.".into());
        }
        if !archived.success() {
            return Err("Could not finish the backup archive".into());
        }
        file.sync_all()
            .map_err(|_| "Cannot finish encrypted output".into())
    })();
    drop(file);
    if result.is_err() {
        let _ = fs::remove_file(output);
    }
    result
}

pub(super) async fn export(
    app: &tauri::AppHandle,
    db: &mut Connection,
    project: &str,
    token: &str,
    data: &Value,
) -> Result<Value> {
    let recipient = fingerprint(field(data, "fingerprint")?)?;
    let directory = data_dir(db)?.to_owned();
    if !directory.ends_with(".probem") {
        return Err("Open a portable project folder before exporting an encrypted backup".into());
    }
    let portable_id = portable::portable_id(&directory)?;
    let dialog = app
        .dialog()
        .file()
        .set_title("Save encrypted Probem backup")
        .add_filter("GPG encrypted archive", &["gpg"])
        .set_file_name(format!(
            "probem-backup-{}.tar.gpg",
            chrono::Utc::now().format("%Y%m%d-%H%M%S")
        ));
    let selected = tauri::async_runtime::spawn_blocking(move || dialog.blocking_save_file())
        .await
        .map_err(|_| "Could not open the save dialog")?;
    let Some(selected) = selected else {
        return Ok(Value::Null);
    };
    let output = selected
        .into_path()
        .map_err(|_| "Choose a local backup file")?;
    let path = output.clone();
    let role = authorize(db, project, token)?;
    if !crate::rbac::is_lead(&role) {
        return Err("Encrypted backup export requires a QA Lead session".into());
    }
    tauri::async_runtime::spawn_blocking(move || -> Result<()> {
        let project_root = directory
            .parent()
            .ok_or("Missing project folder")?
            .canonicalize()
            .map_err(|_| "Cannot resolve the project folder")?;
        let target_parent = path
            .parent()
            .ok_or("Select a location outside the project folder")?
            .canonicalize()
            .map_err(|_| "Cannot access the backup location")?;
        let name = path.file_name().ok_or("Enter a backup filename")?;
        if target_parent.starts_with(&project_root)
            || path.extension().is_none_or(|extension| extension != "gpg")
        {
            return Err("Choose a .gpg file outside the project folder".into());
        }
        let staging = staging()?;
        portable::stage_external_backup(&directory, &portable_id, &staging.0)?;
        encrypt(
            &staging.0,
            &target_parent.join(name),
            &recipient,
            Command::new("gpg"),
        )
    })
    .await
    .map_err(|_| "Encrypted backup task failed")??;
    Ok(json!(output.display().to_string()))
}

fn verify_archive(path: &Path, mut gpg: Command) -> Result<()> {
    if path.extension().is_none_or(|extension| extension != "gpg") || !path.is_file() {
        return Err("Choose a regular .gpg backup file".into());
    }
    let mut decrypt = gpg
        .args(["--no-options", "--batch", "--no-tty", "--decrypt", "--"])
        .arg(path)
        .stdin(Stdio::null())
        .stderr(Stdio::null())
        .stdout(Stdio::piped())
        .spawn()
        .map_err(|_| "Could not run GPG")?;
    let Some(contents) = decrypt.stdout.take() else {
        let _ = decrypt.kill();
        let _ = decrypt.wait();
        return Err("Could not inspect the encrypted archive".into());
    };
    let mut tar = match Command::new("tar")
        .env_remove("TAR_OPTIONS")
        .args(["-tf", "-"])
        .stdin(Stdio::from(contents))
        .stderr(Stdio::null())
        .stdout(Stdio::piped())
        .spawn()
    {
        Ok(tar) => tar,
        Err(_) => {
            let _ = decrypt.kill();
            let _ = decrypt.wait();
            return Err("Could not run tar".into());
        }
    };
    let mut manifest = String::new();
    const LIMIT: u64 = 2 * 1024 * 1024;
    let listed = tar.stdout.take().is_some_and(|pipe| {
        pipe.take(LIMIT + 1).read_to_string(&mut manifest).is_ok()
            && manifest.len() <= LIMIT as usize
    });
    if !listed {
        let _ = tar.kill();
        let _ = decrypt.kill();
    }
    let archive_valid = tar.wait().is_ok_and(|status| status.success());
    let verified = decrypt.wait().is_ok_and(|status| status.success());
    if !listed || !archive_valid || !verified {
        return Err("Could not verify this encrypted archive. Check its integrity and the matching private key.".into());
    }
    if !manifest.lines().any(|path| path == ".probem/project.json")
        || !manifest
            .lines()
            .any(|path| path == ".probem/workspace.sqlite")
    {
        return Err("The archive does not contain a portable Probem workspace".into());
    }
    Ok(())
}

pub(super) async fn verify(
    app: &tauri::AppHandle,
    db: &mut Connection,
    project: &str,
    token: &str,
) -> Result<Value> {
    let dialog = app
        .dialog()
        .file()
        .set_title("Verify encrypted Probem backup")
        .add_filter("GPG encrypted archive", &["gpg"]);
    let selected = tauri::async_runtime::spawn_blocking(move || dialog.blocking_pick_file())
        .await
        .map_err(|_| "Could not open the file picker")?;
    let Some(selected) = selected else {
        return Ok(Value::Null);
    };
    let path = selected
        .into_path()
        .map_err(|_| "Choose a local backup file")?;
    let role = authorize(db, project, token)?;
    if !crate::rbac::is_lead(&role) {
        return Err("Encrypted backup verification requires a QA Lead session".into());
    }
    tauri::async_runtime::spawn_blocking(move || verify_archive(&path, Command::new("gpg")))
        .await
        .map_err(|_| "Could not verify the encrypted backup")??;
    Ok(json!(true))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn encrypted_archive_round_trips_in_an_isolated_keyring() {
        if ["gpg", "tar"]
            .iter()
            .any(|program| Command::new(program).arg("--version").output().is_err())
        {
            return;
        }
        let keyring = staging().unwrap();
        let fixture = staging().unwrap();
        let saved = staging().unwrap();
        let local = || {
            let mut gpg = Command::new("gpg");
            gpg.env("GNUPGHOME", &keyring.0);
            gpg
        };
        let generated = local()
            .args([
                "--batch",
                "--pinentry-mode",
                "loopback",
                "--passphrase",
                "",
                "--quick-generate-key",
                "Probem Backup Fixture",
                "rsa2048",
                "encr",
                "0",
            ])
            .output()
            .unwrap();
        assert!(
            generated.status.success(),
            "{}",
            String::from_utf8_lossy(&generated.stderr)
        );
        let listed = local()
            .args(["--batch", "--with-colons", "--list-keys"])
            .output()
            .unwrap();
        let listing = String::from_utf8(listed.stdout).unwrap();
        let fpr = listing
            .lines()
            .find(|line| line.starts_with("fpr:"))
            .unwrap()
            .split(':')
            .nth(9)
            .unwrap();
        let recipient = fingerprint(fpr).unwrap();
        let dir = fixture.0.join(".probem");
        fs::create_dir(&dir).unwrap();
        let marker = b"Probem test-only backup content 9c65919e";
        fs::write(dir.join("fixture"), marker).unwrap();
        let output = saved.0.join("snapshot.tar.gpg");
        assert!(encrypt(&fixture.0, &output, &"f".repeat(40), local()).is_err());
        assert!(!output.exists());
        encrypt(&fixture.0, &output, &recipient, local()).unwrap();
        assert!(!fs::read(&output)
            .unwrap()
            .windows(marker.len())
            .any(|part| part == marker));
        let decrypted = local()
            .args(["--batch", "--decrypt"])
            .arg(&output)
            .output()
            .unwrap();
        assert!(decrypted.status.success());
        assert!(decrypted
            .stdout
            .windows(marker.len())
            .any(|part| part == marker));
        assert!(verify_archive(&output, local()).is_err());
        fs::write(dir.join("workspace.sqlite"), b"test fixture").unwrap();
        fs::write(dir.join("project.json"), b"{}").unwrap();
        let complete = saved.0.join("complete.tar.gpg");
        encrypt(&fixture.0, &complete, &recipient, local()).unwrap();
        verify_archive(&complete, local()).unwrap();
    }
}
