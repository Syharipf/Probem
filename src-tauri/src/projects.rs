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
        if crate::portable::portable_id(&dir).as_ref().ok() != Some(expected) {
            return Err("The project's .probem folder is missing or has changed. Restore it before reopening.".into());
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

fn update(root: &Path, op: &str, id: &str, name: &str, folder: Option<&Path>) -> Result<Value> {
    let mut db = catalog(root)?;
    let tx = db
        .transaction_with_behavior(TransactionBehavior::Immediate)
        .map_err(sql)?;
    match op {
        "list" => {}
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
) -> Result<Value> {
    let root = app
        .path()
        .app_data_dir()
        .map_err(|_| "Storage unavailable")?;
    let folder = if op == "folder" {
        let picker = app.dialog().file().set_title("Open project folder");
        tauri::async_runtime::spawn_blocking(move || picker.blocking_pick_folder())
            .await
            .map_err(|_| "Cannot open folder picker.")?
            .map(|path| path.into_path().map_err(|_| "Select a local folder."))
            .transpose()?
    } else {
        None
    };
    update(&root, &op, &id, &name, folder.as_deref())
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
        run("export", json!({"version":version,"id":1,"kind":"plan"}));
        let dir = folder.path().join(".probem");
        assert_eq!(std::fs::read_dir(dir.join("reports")).unwrap().count(), 1);
        run("backup", json!({"version":version}));
        assert_eq!(std::fs::read_dir(dir.join("backups")).unwrap().count(), 1);
    }
}
