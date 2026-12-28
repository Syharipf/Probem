use crate::domain::*;
use rusqlite::{params, Connection, OptionalExtension};
use serde_json::{json, Value};
use std::path::Path;
const STORAGE_ERROR: &str = "Cannot access draft storage.";

fn database(root: &Path, project: &str) -> Result<Connection> {
    let directory = crate::projects::workspace_directory(root, project)?;
    std::fs::create_dir_all(&directory).map_err(|_| STORAGE_ERROR)?;
    let db = Connection::open_with_flags(
        directory.join("workspace.sqlite"),
        rusqlite::OpenFlags::default() | rusqlite::OpenFlags::SQLITE_OPEN_NOFOLLOW,
    )
    .map_err(|_| STORAGE_ERROR)?;
    db.execute_batch("PRAGMA trusted_schema=OFF;")
        .map_err(sql)?;
    db.execute(
        "CREATE TABLE IF NOT EXISTS draft (id INTEGER PRIMARY KEY CHECK(id = 1), body TEXT NOT NULL)",
        [],
    ).map_err(|_| STORAGE_ERROR)?;
    Ok(db)
}

pub(crate) fn data_dir(db: &Connection) -> Result<&Path> {
    db.path()
        .and_then(|path| Path::new(path).parent())
        .ok_or_else(|| "Cannot resolve workspace directory".into())
}

pub(crate) fn project_identity(db: &Connection) -> Result<String> {
    let directory = data_dir(db)?;
    if directory.file_name() == Some(".probem".as_ref()) {
        return crate::portable::portable_id(directory);
    }
    directory
        .file_name()
        .and_then(|name| name.to_str())
        .filter(|name| !name.is_empty())
        .map(str::to_owned)
        .ok_or_else(|| "Cannot resolve project identity".into())
}

pub(super) fn read(db: &Connection) -> Result<String> {
    db.query_row("SELECT body FROM draft WHERE id = 1", [], |row| row.get(0))
        .optional()
        .map(Option::unwrap_or_default)
        .map_err(|_| STORAGE_ERROR.into())
}

pub(super) fn write(db: &Connection, body: &str) -> Result<()> {
    if body.len() > 65536 {
        return Err("Draft exceeds 64 KiB.".into());
    }
    db.execute(
        "INSERT INTO draft VALUES (1, ?1) ON CONFLICT(id) DO UPDATE SET body = excluded.body",
        [body],
    )
    .map_err(|_| STORAGE_ERROR)?;
    Ok(())
}

pub(super) fn sql(_: rusqlite::Error) -> String {
    "Workspace storage error".into()
}
pub(crate) fn open(root: &Path, project: &str) -> Result<Connection> {
    let db = database(root, project)?;
    crate::accounts::attach(&db, root)?;
    db.busy_timeout(std::time::Duration::from_secs(10))
        .map_err(sql)?;
    db.execute_batch(
        "CREATE TABLE IF NOT EXISTS users(role TEXT PRIMARY KEY,hash TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS live(id INTEGER PRIMARY KEY,body TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS history(id INTEGER PRIMARY KEY,at TEXT,role TEXT,op TEXT,detail TEXT);
 CREATE TABLE IF NOT EXISTS frozen(id INTEGER PRIMARY KEY,at TEXT,digest TEXT,body TEXT,kind TEXT);
 CREATE TABLE IF NOT EXISTS receipts(key TEXT PRIMARY KEY,digest TEXT,job INTEGER);",
    )
    .map_err(sql)?;
    Ok(db)
}
pub(crate) fn log(db: &Connection, role: &str, op: &str, detail: &str) -> Result<i64> {
    db.execute(
        "INSERT INTO history(at,role,op,detail) VALUES(?,?,?,?)",
        params![now(), role, op, detail],
    )
    .map_err(sql)?;
    Ok(db.last_insert_rowid())
}
pub(crate) fn live(db: &Connection) -> Result<Value> {
    let raw: Option<String> = db
        .query_row("SELECT body FROM live WHERE id=1", [], |r| r.get(0))
        .optional()
        .map_err(sql)?;
    let mut state = match raw {
        Some(x) => serde_json::from_str(&x).map_err(|_| "Unreadable workspace")?,
        None => new_state(),
    };
    calculate(&mut state);
    Ok(state)
}
pub(super) fn list(db: &Connection, query: &str) -> Result<Vec<Value>> {
    let mut stmt = db.prepare(query).map_err(sql)?;
    let items = stmt
        .query_map([], |row| {
            Ok(json!({
                "id": row.get::<_, i64>(0)?,
                "at": row.get::<_, String>(1)?,
                "role": row.get::<_, String>(2)?,
                "op": row.get::<_, String>(3)?,
                "detail": row.get::<_, String>(4)?
            }))
        })
        .map_err(sql)?;
    items.collect::<rusqlite::Result<_>>().map_err(sql)
}

pub(super) fn overview(db: &Connection, state: &Value) -> Result<Value> {
    let history = list(db, "SELECT * FROM history ORDER BY id DESC LIMIT 200")?;
    let snapshots = list(
        db,
        "SELECT id,at,'',kind,digest FROM frozen ORDER BY id DESC",
    )?;
    Ok(
        json!({"state":state,"history":history,"snapshots":snapshots,"draft":read(db)?,"quality":QUALITY}),
    )
}
pub(super) fn save_state(db: &Connection, state: &mut Value, id: i64) -> Result<()> {
    if let Some(rows) = state.get_mut("planning").and_then(|p|p.get_mut("deliverables")).and_then(Value::as_array_mut) {
        for row in rows {
            if row["acceptedVersion"] == "pending" {
                row["acceptedVersion"] = json!(id.to_string());
            }
        }
    }
    state["version"] = json!(id);
    let body = state.to_string();
    if body.len() > 24 * 1024 * 1024 {
        return Err("Revision exceeds local storage limit".into());
    }
    db.execute("INSERT OR REPLACE INTO live VALUES(1,?)", [body])
        .map_err(sql)?;
    Ok(())
}
#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn project_drafts_are_isolated_and_survive_reopening() {
        let root = tempfile::tempdir().unwrap();
        crate::projects::seed_test_projects(root.path());
        let open = |id| database(root.path(), id).unwrap();
        assert!(database(root.path(), "../P1").is_err());
        write(&open("P1"), "Catalog").unwrap();
        assert_eq!(read(&open("P2")).unwrap(), "");
        write(&open("P2"), "Billing").unwrap();
        write(&open("P1"), "Catalog'state revision").unwrap();
        assert!(write(&open("P2"), &"input".repeat(65537)).is_err());
        assert_eq!(read(&open("P1")).unwrap(), "Catalog'state revision");
        assert_eq!(read(&open("P2")).unwrap(), "Billing");
    }
}
