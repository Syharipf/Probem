//! The local catalog owns bookmarks and session IDs. A portable workspace
//! keeps its own identity for snapshots when opened on another machine.
use crate::domain::Result;
use rand_core::{OsRng, RngCore};
use rusqlite::{params, Connection, OpenFlags, OptionalExtension, TransactionBehavior};
use serde_json::{json, Value};
use std::path::Path;
use tauri::Manager;
use tauri_plugin_dialog::DialogExt;

const UNKNOWN: &str = "Unknown project.";
const NAME_LIMIT: usize = 100;

pub fn valid_id(id: &str) -> bool {
    matches!(id, "P1" | "P2")
        || (id.len() == 33
            && id.starts_with('P')
            && id
                .bytes()
                .skip(1)
                .all(|c| c.is_ascii_digit() || (b'a'..=b'f').contains(&c)))
}

fn sql(_: rusqlite::Error) -> String {
    "Cannot access the project catalog.".into()
}

fn legacy_data(path: &Path) -> Result<bool> {
    if !path
        .try_exists()
        .map_err(|_| "Cannot inspect existing project.")?
    {
        return Ok(false);
    }
    let db = Connection::open_with_flags(
        path,
        OpenFlags::SQLITE_OPEN_READ_ONLY | OpenFlags::SQLITE_OPEN_NOFOLLOW,
    )
    .map_err(sql)?;
    for (table, query) in [
        (
            "users",
            "SELECT EXISTS(SELECT 1 FROM users WHERE hash <> '')",
        ),
        (
            "draft",
            "SELECT EXISTS(SELECT 1 FROM draft WHERE length(trim(body)) > 0)",
        ),
    ] {
        let exists: bool = db
            .query_row(
                "SELECT EXISTS(SELECT 1 FROM sqlite_master WHERE type='table' AND name=?)",
                [table],
                |r| r.get(0),
            )
            .map_err(sql)?;
        if exists
            && db
                .query_row(query, [], |r| r.get::<_, bool>(0))
                .map_err(sql)?
        {
            return Ok(true);
        }
    }
    Ok(false)
}

pub(crate) fn catalog(root: &Path) -> Result<Connection> {
    std::fs::create_dir_all(root).map_err(|_| "Cannot create project catalog.")?;
    let mut db = Connection::open_with_flags(
        root.join("projects.sqlite"),
        OpenFlags::default() | OpenFlags::SQLITE_OPEN_NOFOLLOW,
    )
    .map_err(sql)?;
    if db
        .query_row("PRAGMA user_version", [], |r| r.get::<_, i64>(0))
        .map_err(sql)?
        == 0
    {
        let tx = db
            .transaction_with_behavior(TransactionBehavior::Immediate)
            .map_err(sql)?;
        tx.execute_batch("CREATE TABLE IF NOT EXISTS projects (
            id TEXT PRIMARY KEY, name TEXT NOT NULL, name_key TEXT NOT NULL UNIQUE,
            folder TEXT UNIQUE, opened INTEGER NOT NULL DEFAULT 0, recent INTEGER NOT NULL DEFAULT 0
        );
        CREATE TABLE IF NOT EXISTS desktop (singleton INTEGER PRIMARY KEY CHECK(singleton=1), active TEXT REFERENCES projects(id));
        INSERT OR IGNORE INTO desktop VALUES(1,NULL);").map_err(sql)?;
        for (id, name) in [("P1", "Catalog QA"), ("P2", "Billing QA")] {
            if legacy_data(&root.join(id).join("workspace.sqlite"))? {
                tx.execute(
                    "INSERT OR IGNORE INTO projects(id,name,name_key) VALUES(?,?,?)",
                    params![id, name, name.to_lowercase()],
                )
                .map_err(sql)?;
            }
        }
        tx.execute_batch("PRAGMA user_version=1").map_err(sql)?;
        tx.commit().map_err(sql)?;
    }
    Ok(db)
}

fn check(db: &Connection, id: &str) -> Result<()> {
    if !valid_id(id)
        || !db
            .query_row(
                "SELECT EXISTS(SELECT 1 FROM projects WHERE id=?)",
                [id],
                |r| r.get::<_, bool>(0),
            )
            .map_err(sql)?
    {
        return Err(UNKNOWN.into());
    }
    Ok(())
}

pub fn require_member(root: &Path, id: &str) -> Result<()> {
    check(&catalog(root)?, id)
}

pub(crate) fn workspace_directory(root: &Path, id: &str) -> Result<std::path::PathBuf> {
    let db = catalog(root)?;
    check(&db, id)?;
    let folder: Option<String> = db
        .query_row("SELECT folder FROM projects WHERE id=?", [id], |r| r.get(0))
        .map_err(sql)?;
    let legacy = root.join(id);
    let Some(folder) = folder else {
        return Ok(legacy);
    };
    let path = Path::new(&folder);
    if !path.is_absolute()
        || path.canonicalize().as_deref().ok() != Some(path)
        || path.starts_with(root)
        || path.file_name() == Some(".probem".as_ref())
    {
        return Err("Open the original project folder containing .probem.".into());
    }
    db.execute_batch("CREATE TABLE IF NOT EXISTS portable_links (project TEXT PRIMARY KEY, identity TEXT NOT NULL)").map_err(sql)?;
    let binding: Option<String> = db
        .query_row(
            "SELECT identity FROM portable_links WHERE project=?",
            [id],
            |r| r.get(0),
        )
        .optional()
        .map_err(sql)?;
    let dir = path.join(".probem");
    if let Some(expected) = &binding {
        if matches!(dir.symlink_metadata(), Err(e) if e.kind() == std::io::ErrorKind::NotFound) {
            return Err("Project folder .probem is missing.".into());
        }
        if crate::portable::portable_id(&dir).as_ref().ok() != Some(expected) {
            return Err("The existing .probem folder has changed. Preserve it and restore the original folder before reopening.".into());
        }
    }
    let dir = crate::portable::prepare(path, &legacy, id)?;
    if binding.is_none() {
        let identity = crate::portable::portable_id(&dir)?;
        db.execute(
            "INSERT OR IGNORE INTO portable_links(project,identity) VALUES (?,?)",
            params![id, identity],
        )
        .map_err(sql)?;
    }
    Ok(dir)
}

fn view(db: &Connection) -> Result<Value> {
    let active: Option<String> = db
        .query_row("SELECT active FROM desktop", [], |r| r.get(0))
        .map_err(sql)?;
    let mut stmt = db
        .prepare(
            "SELECT id,name,opened,folder FROM projects WHERE recent>=0 ORDER BY recent DESC,id",
        )
        .map_err(sql)?;
    let items = stmt
        .query_map([], |r| {
            Ok(json!({
                "id":r.get::<_,String>(0)?,"name":r.get::<_,String>(1)?,
                "open":r.get::<_,bool>(2)?,"folder":r.get::<_,Option<String>>(3)?
            }))
        })
        .map_err(sql)?
        .collect::<rusqlite::Result<Vec<Value>>>()
        .map_err(sql)?;
    Ok(json!({"items":items,"active":active}))
}

fn name_taken(db: &Connection, name: &str, except: &str) -> Result<bool> {
    db.query_row(
        "SELECT EXISTS(SELECT 1 FROM projects WHERE name_key=? AND id<>?)",
        params![name.to_lowercase(), except],
        |r| r.get(0),
    )
    .map_err(sql)
}

fn name_for(db: &Connection, name: &str, except: &str) -> Result<String> {
    let name = name.trim();
    if name.is_empty() || name.chars().count() > NAME_LIMIT || name.chars().any(char::is_control) {
        return Err("Use a project name of 1–100 visible characters.".into());
    }
    if name_taken(db, name, except)? {
        return Err("A project with this name already exists.".into());
    }
    Ok(name.to_owned())
}

fn register(db: &Connection, name: &str, folder: Option<&str>) -> Result<String> {
    let mut bytes = [0u8; 16];
    OsRng
        .try_fill_bytes(&mut bytes)
        .map_err(|_| "Cannot generate project ID.")?;
    let id = format!("P{:032x}", u128::from_be_bytes(bytes));
    db.execute(
        "INSERT INTO projects(id,name,name_key,folder) VALUES(?,?,?,?)",
        params![id, name, name.to_lowercase(), folder],
    )
    .map_err(sql)?;
    Ok(id)
}

fn bookmark(db: &Connection, path: &Path) -> Result<String> {
    let canonical = path
        .canonicalize()
        .map_err(|_| "Cannot access selected folder.")?;
    if !canonical.is_dir() {
        return Err("Select a folder.".into());
    }
    let folder = canonical.to_str().ok_or("Folder path must be UTF-8.")?;
    if let Some(id) = db
        .query_row("SELECT id FROM projects WHERE folder=?", [folder], |r| {
            r.get::<_, String>(0)
        })
        .optional()
        .map_err(sql)?
    {
        return Ok(id);
    }
    let base = canonical
        .file_name()
        .and_then(|n| n.to_str())
        .map(str::trim)
        .filter(|n| !n.is_empty())
        .unwrap_or("Project");
    let mut candidate: String = base.chars().take(NAME_LIMIT).collect();
    let mut number = 2;
    while name_taken(db, &candidate, "")? {
        let suffix = format!(" ({number})");
        candidate = base
            .chars()
            .take(NAME_LIMIT - suffix.len())
            .collect::<String>()
            + &suffix;
        number += 1;
    }
    register(db, &name_for(db, &candidate, "")?, Some(folder))
}

fn open_tab(db: &Connection, id: &str) -> Result<()> {
    check(db, id)?;
    db.execute(
        "UPDATE projects SET opened=1,recent=(SELECT MAX(recent)+1 FROM projects) WHERE id=?",
        [id],
    )
    .map_err(sql)?;
    db.execute("UPDATE desktop SET active=?", [id])
        .map_err(sql)?;
    Ok(())
}

const RECOVERY_DENIED: &str =
    "Sign in as the QA lead or installation owner to recover this team project.";

/// The legacy catalog directory is the only credential source available while
/// the project's `.probem` folder is missing.
fn legacy_workspace(root: &Path, id: &str) -> Result<Option<Connection>> {
    let path = root.join(id).join("workspace.sqlite");
    if !path
        .try_exists()
        .map_err(|_| "Cannot inspect the project credentials.")?
    {
        return Ok(None);
    }
    Connection::open_with_flags(path, OpenFlags::default() | OpenFlags::SQLITE_OPEN_NOFOLLOW)
        .map(Some)
        .map_err(|_| "Cannot inspect the project credentials.".into())
}

/// A workspace with any account row is a team workspace. Older backups carry
/// the same table, so a revoked backup is still recognized as team data.
fn team_database(db: &Connection) -> Result<bool> {
    let table: bool = db
        .query_row(
            "SELECT EXISTS(SELECT 1 FROM sqlite_master WHERE type='table' AND name='users')",
            [],
            |r| r.get(0),
        )
        .map_err(sql)?;
    if !table {
        return Ok(false);
    }
    db.query_row("SELECT EXISTS(SELECT 1 FROM users)", [], |r| r.get(0))
        .map_err(sql)
}

fn backup_database(folder: &Path) -> Result<Option<Connection>> {
    let dir = if folder.ends_with(".probem") {
        folder.to_path_buf()
    } else {
        folder.join(".probem")
    };
    let path = dir.join("workspace.sqlite");
    if !path
        .try_exists()
        .map_err(|_| "Cannot inspect the backup.")?
    {
        return Ok(None);
    }
    Connection::open_with_flags(
        path,
        OpenFlags::SQLITE_OPEN_READ_ONLY | OpenFlags::SQLITE_OPEN_NOFOLLOW,
    )
    .map(Some)
    .map_err(|_| "Cannot inspect the backup.".into())
}

/// Team status must survive a missing `.probem` folder: trust the local
/// credential copy, then the backup being restored. A central account store
/// supplies `team` through `update_authorized` when neither exists.
fn recovery_team(root: &Path, id: &str, op: &str, folder: Option<&Path>) -> Result<bool> {
    if let Some(db) = legacy_workspace(root, id)? {
        if team_database(&db)? {
            return Ok(true);
        }
    }
    if op == "restore_backup" {
        if let Some(source) = folder {
            if let Some(db) = backup_database(source)? {
                if team_database(&db)? {
                    return Ok(true);
                }
            }
        }
    }
    Ok(false)
}

fn authorize_recovery(
    root: &Path,
    id: &str,
    op: &str,
    folder: Option<&Path>,
    role: Option<&str>,
    team: bool,
) -> Result<()> {
    if !team && !recovery_team(root, id, op, folder)? {
        return Ok(());
    }
    if matches!(role, Some("lead" | "owner")) {
        return Ok(());
    }
    Err(RECOVERY_DENIED.into())
}

fn recovery_identity(
    root: &Path,
    project: &str,
    session: Option<&str>,
) -> Result<(Option<String>, bool)> {
    let catalog = catalog(root)?;
    check(&catalog, project)?;
    catalog.execute_batch("CREATE TABLE IF NOT EXISTS portable_links (project TEXT PRIMARY KEY, identity TEXT NOT NULL)").map_err(sql)?;
    let identity: Option<String> = catalog.query_row(
        "SELECT identity FROM portable_links WHERE project=?", [project], |row| row.get(0)
    ).optional().map_err(sql)?;
    let identity = identity.as_deref().unwrap_or(project);
    let db = crate::accounts::open(root)?;
    let team = crate::accounts::owner_exists(&db)? || crate::accounts::project_team(&db, identity)?;
    let role = session.and_then(|token| crate::workspace::recovery_role(&db, identity, token).ok());
    Ok((role, team))
}

#[cfg(test)]
fn update(root: &Path, op: &str, id: &str, name: &str, folder: Option<&Path>) -> Result<Value> {
    update_authorized(root, op, id, name, folder, None, false)
}

/// Catalog actions with an already-resolved recovery role.
///
/// `role` is `None` when no session exists and otherwise one of `personal`,
/// `lead`, `owner` or another project role. `team` is the authoritative
/// installation membership fact. The central account layer must pass `true`
/// for team projects and the resolved role; this function never downgrades a
/// team project to `personal` when the context is missing.
pub(crate) fn update_authorized(
    root: &Path,
    op: &str,
    id: &str,
    name: &str,
    folder: Option<&Path>,
    role: Option<&str>,
    team: bool,
) -> Result<Value> {
    let mut db = catalog(root)?;
    let recovery = matches!(op, "restore_backup" | "fresh_workspace");
    if recovery { crate::accounts::attach(&db, root)?; }
    let tx = db
        .transaction_with_behavior(TransactionBehavior::Immediate)
        .map_err(sql)?;
    match op {
        "list" => {}
        "restore_backup" | "fresh_workspace" => {
            if op == "restore_backup" && folder.is_none() {
                return Ok(Value::Null);
            }
            let (path, expected): (String, String) = tx.query_row(
                "SELECT folder,identity FROM projects JOIN portable_links ON project=id WHERE id=? AND opened=1 AND folder IS NOT NULL",
                [id], |r| Ok((r.get(0)?, r.get(1)?)),
            ).map_err(|_| "Reopen the project folder first.")?;
            let path = Path::new(&path);
            if !path.is_absolute()
                || path.canonicalize().as_deref().ok() != Some(path)
                || path.starts_with(root)
                || path.ends_with(".probem")
                || !valid_id(&expected)
                || !valid_id(id)
                || (op == "fresh_workspace" && (folder.is_some() || name != "CREATE"))
            {
                return Err("Check the original folder and confirm recovery.".into());
            }
            authorize_recovery(root, id, op, folder, role, team)?;
            let identity = crate::portable::recover(path, &expected, folder)?;
            if identity != expected && team {
                crate::accounts::ensure_project(&tx, &identity, true)?;
                tx.execute(
                    "INSERT INTO acct.memberships(account_id,project,role,temp_role,temp_until,created,updated)
                     SELECT account_id,?1,role,NULL,NULL,created,unixepoch() FROM acct.memberships WHERE project=?2",
                    params![identity, expected],
                ).map_err(sql)?;
            }
            crate::accounts::audit(&tx, Some(&identity), None, role, op, "desktop", true, "", "")?;
            tx.execute(
                "UPDATE portable_links SET identity=? WHERE project=?",
                params![identity, id],
            )
            .map_err(sql)?;
            return tx.commit().map(|_| json!(true)).map_err(sql);
        }
        "create" => open_tab(&tx, &register(&tx, &name_for(&tx, name, "")?, None)?)?,
        "folder" => {
            if let Some(path) = folder {
                open_tab(&tx, &bookmark(&tx, path)?)?;
            }
        }
        "open" => open_tab(&tx, id)?,
        "activate" if id.is_empty() => {
            tx.execute("UPDATE desktop SET active=NULL", [])
                .map_err(sql)?;
        }
        "activate" => {
            check(&tx, id)?;
            if tx.execute("UPDATE desktop SET active=?1 WHERE EXISTS(SELECT 1 FROM projects WHERE id=?1 AND opened=1)",[id]).map_err(sql)?==0{return Err("Open the project first.".into());}
        }
        "close" | "remove" => {
            check(&tx, id)?;
            // Negative recency hides the bookmark. Reopening the folder restores its ID.
            if op == "remove" {
                if tx
                    .execute(
                        "UPDATE projects SET opened=0,recent=-1 WHERE id=? AND folder IS NOT NULL",
                        [id],
                    )
                    .map_err(sql)?
                    == 0
                {
                    return Err("Only folder projects can be removed from the list.".into());
                }
            } else {
                tx.execute("UPDATE projects SET opened=0 WHERE id=?", [id])
                    .map_err(sql)?;
            }
            tx.execute("UPDATE desktop SET active=(SELECT id FROM projects WHERE opened=1 ORDER BY recent DESC LIMIT 1) WHERE active=?",[id]).map_err(sql)?;
        }
        "rename" => {
            check(&tx, id)?;
            let name = name_for(&tx, name, id)?;
            tx.execute(
                "UPDATE projects SET name=?,name_key=? WHERE id=?",
                params![name, name.to_lowercase(), id],
            )
            .map_err(sql)?;
        }
        _ => return Err("Unknown catalog action.".into()),
    }
    let result = view(&tx)?;
    tx.commit().map_err(sql)?;
    Ok(result)
}

#[tauri::command]
pub async fn projects(
    app: tauri::AppHandle,
    op: String,
    id: String,
    name: String,
    session: Option<String>,
) -> Result<Value> {
    let root = app
        .path()
        .app_data_dir()
        .map_err(|_| "Storage unavailable")?;
    let folder = if matches!(op.as_str(), "folder" | "restore_backup") {
        let picker = app.dialog().file().set_title(if op == "restore_backup" {
            "Select the backup folder containing .probem"
        } else {
            "Open project folder"
        });
        tauri::async_runtime::spawn_blocking(move || picker.blocking_pick_folder())
            .await
            .map_err(|_| "Cannot open folder picker.")?
            .map(|path| path.into_path().map_err(|_| "Select a local folder."))
            .transpose()?
    } else {
        None
    };
    let (role, team) = if matches!(op.as_str(), "restore_backup" | "fresh_workspace") {
        recovery_identity(&root, &id, session.as_deref())?
    } else {
        (None, false)
    };
    update_authorized(
        &root,
        &op,
        &id,
        &name,
        folder.as_deref(),
        role.as_deref(),
        team,
    )
}

#[cfg(test)]
pub fn seed_test_projects(root: &Path) {
    let db = catalog(root).unwrap();
    db.execute_batch(
        "INSERT INTO projects(id,name,name_key) VALUES ('P1','One','one'),('P2','Two','two')",
    )
    .unwrap();
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::workspace::{authorize, login, open};
    use tempfile::tempdir;

    #[test]
    fn tabs_survive_reopens_and_home_preserves_open_tabs() {
        let root = tempdir().unwrap();
        let call = |op, id, name| update(root.path(), op, id, name, None);
        assert_eq!(
            call("list", "", "").unwrap(),
            json!({"active":null,"items":[]})
        );
        let first = call("create", "", "  Shop  ").unwrap();
        let shop = first["active"].as_str().unwrap();
        assert!(valid_id(shop));
        assert_eq!(first["items"][0]["name"], "Shop");
        assert!(call("create", "", "shop").is_err());
        assert!(call("create", "", "  ").is_err());
        let second = call("create", "", "Billing").unwrap();
        let billing = second["active"].as_str().unwrap();
        assert_ne!(shop, billing);
        assert_eq!(second["items"][0]["id"], billing);
        assert!(call("rename", billing, "SHOP").is_err());
        let renamed = call("rename", shop, "Retail").unwrap();
        assert_eq!(renamed["items"][1]["name"], "Retail");
        let home = call("activate", "", "").unwrap();
        assert!(home["active"].is_null());
        assert_eq!(home["items"], renamed["items"]);
        assert_eq!(call("list", "", "").unwrap(), home);
        assert_eq!(call("activate", shop, "").unwrap()["active"], shop);
        assert_eq!(call("close", shop, "").unwrap()["active"], billing);
        assert!(call("activate", shop, "").is_err());
        assert!(call("close", billing, "").unwrap()["active"].is_null());
        let reopened = call("open", shop, "").unwrap();
        assert_eq!(reopened["items"][0]["id"], shop);
        assert_eq!(call("list", "", "").unwrap(), reopened);
    }

    #[test]
    fn removing_a_bookmark_keeps_the_project_and_folder() {
        let root = tempdir().unwrap();
        let folder = tempdir().unwrap();
        let file = folder.path().join("source.txt");
        std::fs::write(&file, "untouched").unwrap();
        let call = |op, id| update(root.path(), op, id, "", None);
        let select = || update(root.path(), "folder", "", "", Some(folder.path())).unwrap();
        let first = select();
        let id = first["active"].as_str().unwrap();
        let second = tempdir().unwrap();
        let other = update(root.path(), "folder", "", "", Some(second.path())).unwrap();
        let other_id = other["active"].as_str().unwrap();
        assert_eq!(call("remove", other_id).unwrap()["active"], id);
        call("close", id).unwrap();
        let empty = json!({"items":[],"active":null});
        assert_eq!(call("remove", id).unwrap(), empty);
        assert_eq!(call("list", "").unwrap(), empty);
        assert_eq!(select(), first);
        assert_eq!(std::fs::read_to_string(file).unwrap(), "untouched");
        assert!(call("remove", "../P1").is_err());
    }

    #[test]
    fn cannot_access_unregistered_or_other_projects() {
        let root = tempdir().unwrap();
        let path = root.path();
        for id in [
            "../P1",
            "P1",
            "P2",
            "P00000000000000000000000000000000",
            "/tmp",
            "..",
            "",
        ] {
            assert!(open(path, id).is_err());
            assert!(update(path, "open", id, "", None).is_err());
        }
        assert!(!path.join("P1").exists());
        let a = update(path, "create", "", "One", None).unwrap();
        let b = update(path, "create", "", "Two", None).unwrap();
        let first = a["active"].as_str().unwrap();
        let second = b["active"].as_str().unwrap();
        let mut db = open(path, first).unwrap();
        let login = login(
            &mut db,
            first,
            &json!({"role":"tester","password":"tester-fixture","lead":"lead-fixture"}),
            true,
        )
        .unwrap();
        let token = login["token"].as_str().unwrap();
        assert_eq!(authorize(&db, first, token).unwrap(), "tester");
        assert!(authorize(&open(path, second).unwrap(), second, token).is_err());
    }

    #[test]
    fn legacy_empty_databases_are_not_sample_projects() {
        for (setup, expected) in [
            ("CREATE TABLE draft(body); INSERT INTO draft VALUES ('')", 0),
            (
                "CREATE TABLE draft(body); INSERT INTO draft VALUES ('my notes')",
                1,
            ),
            (
                "CREATE TABLE users(hash); INSERT INTO users VALUES ('stored')",
                1,
            ),
        ] {
            let root = tempdir().unwrap();
            let path = root.path().join("P2");
            std::fs::create_dir(&path).unwrap();
            Connection::open(path.join("workspace.sqlite"))
                .unwrap()
                .execute_batch(setup)
                .unwrap();
            let list = update(root.path(), "list", "", "", None).unwrap();
            assert_eq!(list["items"].as_array().unwrap().len(), expected);
            assert!(list["active"].is_null());
            assert!(!root.path().join("P1").exists());
            if expected == 1 {
                assert_eq!(list["items"][0]["id"], "P2");
            }
        }
    }

    #[test]
    fn canonical_bookmarks_reuse_portable_storage() {
        let root = tempdir().unwrap();
        let outside = tempdir().unwrap();
        let folder = outside.path().join("QA");
        std::fs::create_dir(&folder).unwrap();
        update(root.path(), "create", "", "QA", None).unwrap();
        let choose =
            |path: Option<&Path>| update(root.path(), "folder", "", "ignored", path).unwrap();
        let selected = choose(Some(&folder));
        assert_eq!(selected["items"][0]["name"], "QA (2)");
        assert_eq!(
            selected["items"][0]["folder"],
            json!(folder.canonicalize().unwrap())
        );
        let id = selected["active"].as_str().unwrap();
        open(root.path(), id).unwrap();
        let closed = update(root.path(), "close", id, "", None).unwrap();
        assert_eq!(choose(None), closed);
        assert_eq!(choose(Some(&folder.join("."))), selected);
        assert!(folder.join(".probem/workspace.sqlite").is_file());
        assert_eq!(std::fs::read_dir(&folder).unwrap().count(), 1);
        std::fs::rename(folder.join(".probem"), folder.join("saved")).unwrap();
        assert!(open(root.path(), id).is_err());
        assert!(!folder.join(".probem").exists());
        let recover = |op, name, source: Option<&Path>| update(root.path(), op, id, name, source);
        assert!(recover("fresh_workspace", "", None).is_err());
        assert_eq!(recover("restore_backup", "", None).unwrap(), Value::Null);
        let other = tempdir().unwrap();
        crate::portable::prepare(other.path(), &root.path().join("unused"), "P2").unwrap();
        assert!(recover("restore_backup", "", Some(other.path())).is_err());
        let backup = tempdir().unwrap();
        let original = backup.path().join(".probem");
        std::fs::rename(folder.join("saved"), &original).unwrap();
        let identity = crate::portable::portable_id(&original).unwrap();
        assert_eq!(
            recover("restore_backup", "", Some(backup.path())).unwrap(),
            true
        );
        assert_eq!(
            crate::portable::portable_id(&folder.join(".probem")).unwrap(),
            identity
        );
        assert!(recover("fresh_workspace", "CREATE", None).is_err());
        std::fs::rename(folder.join(".probem"), folder.join("restored")).unwrap();
        recover("fresh_workspace", "CREATE", None).unwrap();
        assert_ne!(
            crate::portable::portable_id(&folder.join(".probem")).unwrap(),
            identity
        );
        open(root.path(), id).unwrap();
        assert!(original.join("workspace.sqlite").exists());
    }

    #[test]
    fn migrated_snapshots_survive_a_new_catalog() {
        use crate::workspace::perform;
        let first = tempdir().unwrap();
        let second = tempdir().unwrap();
        let folder = tempdir().unwrap();
        let old = update(first.path(), "create", "", "Shop", None).unwrap();
        let id = old["active"].as_str().unwrap();
        let mut db = open(first.path(), id).unwrap();
        perform(
            &mut db,
            first.path(),
            id,
            "personal",
            "requirement",
            &json!({"title":"Checkout"}),
        )
        .unwrap();
        perform(
            &mut db,
            first.path(),
            id,
            "personal",
            "snapshot",
            &json!({"version":1}),
        )
        .unwrap();
        drop(db);
        catalog(first.path())
            .unwrap()
            .execute(
                "UPDATE projects SET folder=?1 WHERE id=?2",
                params![folder.path().canonicalize().unwrap().to_str().unwrap(), id],
            )
            .unwrap();
        drop(open(first.path(), id).unwrap());
        assert!(first.path().join(id).join("workspace.sqlite").is_file());
        let new = update(second.path(), "folder", "", "", Some(folder.path())).unwrap();
        let local = new["active"].as_str().unwrap();
        let mut db = open(second.path(), local).unwrap();
        let mut run = |op: &str, data: Value| {
            perform(&mut db, second.path(), local, "personal", op, &data).unwrap()
        };
        let state = run("read", json!({}));
        assert_eq!(state["state"]["requirements"][0]["title"], "Checkout");
        let version = &state["state"]["version"];
        let output = run("export", json!({"version":version,"id":1,"kind":"plan"}));
        let dir = folder.path().join(".probem");
        let html = std::path::Path::new(output.as_str().unwrap());
        assert_eq!(html.parent(), Some(dir.join("reports").as_path()));
        assert!(html.is_file());
        assert!(html.with_extension("html.sha256").is_file());
        run("backup", json!({"version":version}));
        assert_eq!(std::fs::read_dir(dir.join("backups")).unwrap().count(), 1);
    }

    fn team_fixture() -> (tempfile::TempDir, tempfile::TempDir, String) {
        let root = tempdir().unwrap();
        let outside = tempdir().unwrap();
        let folder = outside.path().join("Team");
        std::fs::create_dir(&folder).unwrap();
        let listed = update(root.path(), "folder", "", "", Some(&folder)).unwrap();
        let id = listed["active"].as_str().unwrap().to_owned();
        let mut db = open(root.path(), &id).unwrap();
        login(
            &mut db,
            &id,
            &json!({"role":"lead","password":"tester-fixture","lead":"lead-fixture"}),
            true,
        )
        .unwrap();
        db.execute(
            "INSERT OR REPLACE INTO live(id,body) VALUES(1,?)",
            [json!({"version":1,"requirements":[{"title":"Saved"}]}).to_string()],
        )
        .unwrap();
        db.execute_batch(
            "CREATE TABLE mcp_grants(account TEXT PRIMARY KEY, credential TEXT NOT NULL,
                fingerprint TEXT UNIQUE NOT NULL, writable INTEGER NOT NULL, expires INTEGER NOT NULL);
             INSERT INTO mcp_grants VALUES('lead','old','old',1,0);
             CREATE TABLE guest_members(id TEXT PRIMARY KEY, role TEXT NOT NULL, credential TEXT UNIQUE NOT NULL,
                expires INTEGER NOT NULL, name TEXT NOT NULL);
             INSERT INTO guest_members VALUES('g1','tester','old',0,'Guest');
             CREATE TABLE guest_invites(id TEXT PRIMARY KEY, role TEXT NOT NULL, credential TEXT UNIQUE NOT NULL,
                expires INTEGER NOT NULL);
             INSERT INTO guest_invites VALUES('i1','tester','old',0);
             CREATE TABLE guest_passkeys(member TEXT PRIMARY KEY, key_id BLOB UNIQUE NOT NULL,
                scope TEXT NOT NULL, body TEXT NOT NULL);
             INSERT INTO guest_passkeys VALUES('g1','key','scope','{}');",
        )
        .unwrap();
        let legacy = root.path().join(&id);
        std::fs::create_dir_all(&legacy).unwrap();
        std::fs::copy(
            folder.join(".probem/workspace.sqlite"),
            legacy.join("workspace.sqlite"),
        )
        .unwrap();
        (root, outside, id)
    }

    #[test]
    fn team_recovery_requires_a_lead_and_does_not_revive_backup_access() {
        let (root, outside, id) = team_fixture();
        let folder = outside.path().join("Team");
        let dir = folder.join(".probem");
        let saved = crate::portable::backup(&dir, &id).unwrap();
        let backup = tempdir().unwrap();
        std::fs::rename(saved, backup.path().join(".probem")).unwrap();
        std::fs::rename(&dir, folder.join("saved")).unwrap();

        let tester = recovery_identity(root.path(), &id, Some("bad-token")).unwrap().0;
        assert!(tester.is_none());
        let mut db = Connection::open(root.path().join(&id).join("workspace.sqlite")).unwrap();
        crate::accounts::attach(&db, root.path()).unwrap();
        let tester = login(
            &mut db,
            &id,
            &json!({"role":"tester","password":"tester-fixture"}),
            false,
        )
        .unwrap()["token"]
            .as_str()
            .unwrap()
            .to_owned();
        let lead = login(
            &mut db,
            &id,
            &json!({"role":"lead","password":"lead-fixture"}),
            false,
        )
        .unwrap()["token"]
            .as_str()
            .unwrap()
            .to_owned();
        assert_eq!(
            recovery_identity(root.path(), &id, Some(tester.as_str()))
                .unwrap().0
                .as_deref(),
            Some("tester")
        );
        assert_eq!(
            recovery_identity(root.path(), &id, Some(lead.as_str()))
                .unwrap().0
                .as_deref(),
            Some("lead")
        );

        let restore = |role: Option<&str>| {
            update_authorized(
                root.path(),
                "restore_backup",
                &id,
                "",
                Some(backup.path()),
                role,
                true,
            )
        };
        assert!(restore(None).is_err());
        assert!(restore(Some("personal")).is_err());
        assert!(restore(Some(tester.as_str())).is_err());
        let authorized = recovery_identity(root.path(), &id, Some(&lead)).unwrap();
        assert_eq!(restore(authorized.0.as_deref()).unwrap(), json!(true));

        let restored = Connection::open(dir.join("workspace.sqlite")).unwrap();
        for table in [
            "users",
            "mcp_grants",
            "guest_members",
            "guest_invites",
            "guest_passkeys",
        ] {
            let exists: bool = restored
                .query_row(
                    "SELECT EXISTS(SELECT 1 FROM sqlite_master WHERE type='table' AND name=?)",
                    [table],
                    |r| r.get(0),
                )
                .unwrap();
            assert!(!exists, "{table} survived the restore");
        }
        let body: String = restored
            .query_row("SELECT body FROM live WHERE id=1", [], |r| r.get(0))
            .unwrap();
        assert!(body.contains("Saved"));
        assert_eq!(crate::portable::portable_id(&dir).unwrap(), id);
        assert!(folder.join("saved/workspace.sqlite").is_file());
    }

    #[test]
    fn fresh_recovery_keeps_team_projects_behind_a_lead() {
        let (root, outside, id) = team_fixture();
        let folder = outside.path().join("Team");
        std::fs::rename(folder.join(".probem"), folder.join("saved")).unwrap();
        let fresh = |role: Option<&str>| {
            update_authorized(
                root.path(),
                "fresh_workspace",
                &id,
                "CREATE",
                None,
                role,
                true,
            )
        };
        assert!(fresh(None).is_err());
        let mut db = Connection::open(root.path().join(&id).join("workspace.sqlite")).unwrap();
        crate::accounts::attach(&db, root.path()).unwrap();
        let lead = login(
            &mut db,
            &id,
            &json!({"role":"lead","password":"lead-fixture"}),
            false,
        )
        .unwrap()["token"]
            .as_str()
            .unwrap()
            .to_owned();
        let authorized = recovery_identity(root.path(), &id, Some(&lead)).unwrap();
        assert_eq!(fresh(authorized.0.as_deref()).unwrap(), json!(true));
        assert!(folder.join(".probem/workspace.sqlite").is_file());
        assert_ne!(
            crate::portable::portable_id(&folder.join(".probem")).unwrap(),
            id
        );
    }
}
