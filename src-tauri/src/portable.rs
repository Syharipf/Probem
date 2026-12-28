//! Adopt an existing portable workspace or publish a complete, staged copy.
//! The legacy directory remains untouched as a recovery source.
use crate::{domain::Result, projects::valid_id};
use rusqlite::{Connection, OpenFlags, MAIN_DB};
use serde::Deserialize;
use std::{
    fs,
    io::ErrorKind,
    path::{Path, PathBuf},
};

const DB: &str = "workspace.sqlite";
const UNSAFE: &str = "Unsafe workspace path. Use regular files and directories only.";
const IO: &str = "Cannot access portable workspace. Check folder permissions and free space.";
const INVALID: &str = "Unrecognized .probem workspace. Existing files were left untouched.";

#[derive(Deserialize)]
struct Manifest {
    version: u32,
    id: String,
}

fn inspect(path: &Path) -> Result<Option<fs::Metadata>> {
    match fs::symlink_metadata(path) {
        Ok(info) => {
            if !info.is_file() && !info.is_dir() {
                return Err(UNSAFE.into());
            }
            #[cfg(unix)]
            if info.is_file() && std::os::unix::fs::MetadataExt::nlink(&info) != 1 {
                return Err(UNSAFE.into());
            }
            Ok(Some(info))
        }
        Err(err) if err.kind() == ErrorKind::NotFound => Ok(None),
        Err(_) => Err(IO.into()),
    }
}

fn directory(path: &Path) -> Result<()> {
    if !inspect(path)?.is_some_and(|m| m.is_dir()) {
        return Err(UNSAFE.into());
    }
    Ok(())
}

pub fn portable_id(dir: &Path) -> Result<String> {
    directory(dir)?;
    let manifest = dir.join("project.json");
    if !inspect(&manifest)?.is_some_and(|m| m.is_file() && m.len() <= 4096) {
        return Err(INVALID.into());
    }
    let data: Manifest =
        serde_json::from_slice(&fs::read(manifest).map_err(|_| IO)?).map_err(|_| INVALID)?;
    if data.version != 1 || !valid_id(&data.id) {
        return Err(INVALID.into());
    }
    Ok(data.id)
}

pub(crate) fn database(dir: &Path) -> Result<bool> {
    let present = match inspect(&dir.join(DB))? {
        Some(m) if !m.is_file() => return Err(UNSAFE.into()),
        Some(_) => true,
        None => false,
    };
    for ext in ["-wal", "-journal", "-shm"] {
        if let Some(m) = inspect(&dir.join(format!("{DB}{ext}")))? {
            if !present || !m.is_file() {
                return Err(UNSAFE.into());
            }
        }
    }
    Ok(present)
}

// Legacy attachment and export directories are flat. Never traverse subdirectories.
fn copy_files(src: &Path, dst: &Path) -> Result<()> {
    if inspect(src)?.is_none() {
        return Ok(());
    }
    directory(src)?;
    for entry in fs::read_dir(src).map_err(|_| IO)? {
        let entry = entry.map_err(|_| IO)?;
        if !inspect(&entry.path())?.is_some_and(|m| m.is_file()) {
            return Err(UNSAFE.into());
        }
        let mut file = fs::File::open(entry.path()).map_err(|_| IO)?;
        let mut target = fs::File::create_new(dst.join(entry.file_name())).map_err(|_| IO)?;
        std::io::copy(&mut file, &mut target)
            .and_then(|_| target.sync_all())
            .map_err(|_| IO)?;
    }
    Ok(())
}

// Access state lives outside the workspace database now. A restored backup is
// content only: never carry old passwords, MCP grants or web sessions across.
fn scrub_access(dir: &Path) -> Result<()> {
    let db = Connection::open_with_flags(
        dir.join(DB),
        OpenFlags::default() | OpenFlags::SQLITE_OPEN_NOFOLLOW,
    )
    .map_err(|_| IO)?;
    db.execute_batch(
        "PRAGMA secure_delete=ON;
         DROP TABLE IF EXISTS mcp_grants;
         DROP TABLE IF EXISTS guest_passkeys;
         DROP TABLE IF EXISTS guest_members;
         DROP TABLE IF EXISTS guest_invites;
         DROP TABLE IF EXISTS users;
         VACUUM;",
    )
    .map_err(|_| IO)?;
    Ok(())
}

fn stage(
    dir: &Path,
    source_dir: Option<&Path>,
    project: &str,
    backup: bool,
    scrub: bool,
) -> Result<()> {
    fs::write(dir.join(".gitignore"), "*\n").map_err(|_| IO)?;
    for name in ["attachments", "reports", "evidence"] {
        fs::create_dir(dir.join(name)).map_err(|_| IO)?;
    }
    let dest = dir.join(DB);
    if let Some(legacy) = source_dir {
        if database(legacy)? {
            let source = Connection::open_with_flags(
                legacy.join(DB),
                OpenFlags::SQLITE_OPEN_READ_ONLY | OpenFlags::SQLITE_OPEN_NOFOLLOW,
            )
            .map_err(|_| IO)?;
            source
                .backup(MAIN_DB, &dest, None)
                .map_err(|_| "Cannot safely copy the legacy database.")?;
        } else if backup {
            return Err(INVALID.into());
        }
    }
    if scrub {
        scrub_access(dir)?;
    } else if !dest.try_exists().map_err(|_| IO)? {
        Connection::open(&dest)
            .and_then(|db| db.execute_batch("PRAGMA user_version=0"))
            .map_err(|_| IO)?;
    }
    if let Some(legacy) = source_dir {
        copy_files(&legacy.join("attachments"), &dir.join("attachments"))?;
        if backup {
            copy_files(&legacy.join("evidence"), &dir.join("evidence"))?;
        } else {
            copy_files(&legacy.join("exports"), &dir.join("reports"))?;
        }
    }
    write_manifest(dir, project)
}

fn write_manifest(dir: &Path, project: &str) -> Result<()> {
    fs::write(
        dir.join("project.json"),
        serde_json::json!({"version":1,"id":project}).to_string(),
    )
    .map_err(|_| IO.into())
}

pub(crate) fn recover(folder: &Path, expected: &str, backup: Option<&Path>) -> Result<String> {
    directory(folder)?;
    if inspect(&folder.join(".probem"))?.is_some() {
        return Err("An existing .probem folder must be preserved. Check the project path.".into());
    }
    if let Some(source) = backup {
        let dir = if source.ends_with(".probem") {
            source.to_path_buf()
        } else {
            source.join(".probem")
        };
        if portable_id(&dir)? != expected {
            return Err("This backup belongs to another project.".into());
        }
        for sub in ["attachments", "evidence", "reports"] {
            directory(&dir.join(sub))?;
        }
        if !database(&dir)? {
            return Err(INVALID.into());
        }
        let db = Connection::open_with_flags(
            dir.join(DB),
            OpenFlags::SQLITE_OPEN_READ_ONLY | OpenFlags::SQLITE_OPEN_NOFOLLOW,
        )
        .map_err(|_| IO)?;
        if db
            .query_row("PRAGMA quick_check", [], |row| row.get::<_, String>(0))
            .map_err(|_| INVALID)?
            != "ok"
            || !db
                .query_row(
                    "SELECT EXISTS(SELECT 1 FROM sqlite_master WHERE type='table' AND name='live')",
                    [],
                    |r| r.get::<_, bool>(0),
                )
                .map_err(|_| INVALID)?
        {
            return Err(INVALID.into());
        }
        drop(db);
        publish(folder, Some(&dir), expected, true, true)?;
        Ok(expected.to_owned())
    } else {
        let identity = format!("P{}", uuid::Uuid::new_v4().simple());
        let result = publish(folder, None, &identity, false, false);
        result.map(|_| identity)
    }
}

pub fn prepare(folder: &Path, legacy: &Path, project: &str) -> Result<PathBuf> {
    if !valid_id(project) {
        return Err("Invalid project identifier.".into());
    }
    directory(folder)?;
    if inspect(legacy)?.is_some_and(|m| !m.is_dir()) {
        return Err(UNSAFE.into());
    }
    let dir = folder.join(".probem");
    if inspect(&dir)?.is_some() {
        let id = portable_id(&dir)?;
        if id != project
            && inspect(legacy)?.is_some()
            && fs::read_dir(legacy).map_err(|_| IO)?.next().is_some()
        {
            return Err("The portable workspace and local records belong to different projects. Preserve both before opening.".into());
        }
        if !database(&dir)? {
            return Err(INVALID.into());
        }
        for name in ["attachments", "reports", "evidence"] {
            directory(&dir.join(name))?;
        }
        if inspect(&dir.join(".gitignore"))?.is_some_and(|m| !m.is_file()) {
            return Err(UNSAFE.into());
        }
        return Ok(dir);
    }
    publish(folder, Some(legacy), project, false, false)
}

pub fn backup(dir: &Path, project: &str) -> Result<PathBuf> {
    if portable_id(dir)? != project {
        return Err(INVALID.into());
    }
    let backups = dir.join("backups");
    if inspect(&backups)?.is_none() {
        fs::create_dir(&backups).map_err(|_| IO)?;
    }
    directory(&backups)?;
    let folder = backups.join(uuid::Uuid::new_v4().to_string());
    fs::create_dir(&folder).map_err(|_| IO)?;
    let result = publish(&folder, Some(dir), project, true, false);
    if result.is_err() {
        let _ = fs::remove_dir(folder);
    }
    result
}

pub(crate) fn stage_external_backup(dir: &Path, project: &str, folder: &Path) -> Result<PathBuf> {
    if portable_id(dir)? != project {
        return Err(INVALID.into());
    }
    let staged = publish(folder, Some(dir), project, true, false)?;
    let db = Connection::open_with_flags(
        staged.join(DB),
        OpenFlags::SQLITE_OPEN_READ_ONLY | OpenFlags::SQLITE_OPEN_NOFOLLOW,
    )
    .map_err(|_| IO)?;
    if db
        .query_row("PRAGMA quick_check", [], |row| row.get::<_, String>(0))
        .map_err(|_| INVALID)?
        != "ok"
    {
        return Err(INVALID.into());
    }
    Ok(staged)
}

fn publish(
    folder: &Path,
    legacy: Option<&Path>,
    project: &str,
    backup: bool,
    scrub: bool,
) -> Result<PathBuf> {
    let dir = folder.join(".probem");
    let tmp = folder.join(format!(".probem-stage-{}", uuid::Uuid::new_v4()));
    let mut builder = fs::DirBuilder::new();
    #[cfg(unix)]
    std::os::unix::fs::DirBuilderExt::mode(&mut builder, 0o700);
    builder.create(&tmp).map_err(|_| IO)?;
    let result = stage(&tmp, legacy, project, backup, scrub).and_then(|_| {
        if inspect(&dir)?.is_some() {
            return Err(INVALID.into());
        }
        fs::rename(&tmp, &dir).map_err(|_| IO.to_string())
    });
    if let Err(error) = result {
        let _ = fs::remove_dir_all(tmp);
        return Err(error);
    }
    Ok(dir)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn migrates_live_wal_and_retains_independent_backups() {
        let folder = tempfile::tempdir().unwrap();
        let legacy = tempfile::tempdir().unwrap();
        let old = legacy.path();
        for name in ["attachments", "exports"] {
            fs::create_dir(old.join(name)).unwrap();
            fs::write(old.join(name).join("sample"), "source").unwrap();
        }
        let db = Connection::open(old.join(DB)).unwrap();
        db.execute_batch(
            "PRAGMA journal_mode=WAL; CREATE TABLE data(n); INSERT INTO data VALUES (17);",
        )
        .unwrap();
        let dir = prepare(folder.path(), old, "P1").unwrap();
        assert_eq!(
            fs::read_to_string(dir.join("reports/sample")).unwrap(),
            "source"
        );
        assert!(old.join("attachments/sample").is_file());
        db.execute_batch("DELETE FROM data").unwrap();
        prepare(folder.path(), old, "P1").unwrap();
        assert!(prepare(folder.path(), old, "P2").is_err());
        assert!(backup(&dir, "P2").is_err());
        let copy = backup(&dir, "P1").unwrap();
        assert_eq!(portable_id(&copy).unwrap(), "P1");
        assert!(copy.join("attachments/sample").is_file());
        assert!(!copy.join("reports/sample").exists());
        assert!(!copy.join("backups").exists());
        let copied = Connection::open(copy.join(DB)).unwrap();
        assert_eq!(
            copied
                .query_row("SELECT n FROM data", [], |r| r.get::<_, i64>(0))
                .unwrap(),
            17
        );
    }
    #[test]
    fn initializes_once_and_rejects_unknown_directories() {
        let root = tempfile::tempdir().unwrap();
        let folder = root.path();
        let old = folder.join("absent");
        assert!(prepare(folder, &old, "../x").is_err());
        let dir = prepare(folder, &old, "P1").unwrap();
        assert!(dir.join(DB).is_file());
        assert_eq!(fs::read_to_string(dir.join(".gitignore")).unwrap(), "*\n");
        assert_eq!(prepare(folder, &old, "P2").unwrap(), dir);
        assert_eq!(portable_id(&dir).unwrap(), "P1");
        fs::remove_file(dir.join("project.json")).unwrap();
        assert!(prepare(folder, &old, "P1").is_err());
        assert!(dir.join(DB).exists());
    }
    #[cfg(unix)]
    #[test]
    fn unsafe_paths_never_publish_partial_data() {
        use std::os::unix::fs::symlink;
        let folder = tempfile::tempdir().unwrap();
        let old = tempfile::tempdir().unwrap();
        let attachment = old.path().join("attachments");
        fs::create_dir(&attachment).unwrap();
        symlink(folder.path(), attachment.join("link")).unwrap();
        assert!(prepare(folder.path(), old.path(), "P1").is_err());
        assert_eq!(fs::read_dir(folder.path()).unwrap().count(), 0);
        fs::remove_file(attachment.join("link")).unwrap();
        let dir = prepare(folder.path(), old.path(), "P1").unwrap();
        symlink(old.path(), dir.join("backups")).unwrap();
        assert!(backup(&dir, "P1").is_err());
        symlink(old.path(), dir.join("workspace.sqlite-wal")).unwrap();
        assert!(prepare(folder.path(), old.path(), "P1").is_err());
    }
}
