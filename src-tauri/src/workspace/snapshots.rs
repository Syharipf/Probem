use super::storage::{read, sql, write};
use crate::domain::*;
use crate::reports;
use rusqlite::{params, Connection};
use serde_json::{json, Value};
use std::io::Write;
use std::path::Path;
pub(super) fn freeze(db: &Connection, project: &str, state: &Value, kind: &str) -> Result<()> {
    let at = now();
    let mut snapshot = json!({"at":at,"project":project,"state":state});
    if kind == "backup" {
        let mut stmt = db
            .prepare("SELECT key,digest,job FROM receipts ORDER BY job")
            .map_err(sql)?;
        let receipts = stmt
            .query_map([], |r| {
                Ok(json!([
                    r.get::<_, String>(0)?,
                    r.get::<_, String>(1)?,
                    r.get::<_, i64>(2)?
                ]))
            })
            .map_err(sql)?
            .collect::<rusqlite::Result<Vec<Value>>>()
            .map_err(sql)?;
        snapshot["draft"] = json!(read(db)?);
        snapshot["receipts"] = json!(receipts);
    }
    let body = snapshot.to_string();
    db.execute(
        "INSERT INTO frozen(at,digest,body,kind) VALUES(?,?,?,?)",
        params![at, digest(&body), body, kind],
    )
    .map_err(sql)?;
    Ok(())
}
pub(super) fn frozen(db: &Connection, project: &str, input: &Value, kind: &str) -> Result<Value> {
    let id = input["id"].as_i64().ok_or("Select input snapshot")?;
    let (hash, body): (String, String) = db
        .query_row(
            "SELECT digest,body FROM frozen WHERE id=? AND kind=?",
            params![id, kind],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .map_err(|_| "Unknown snapshot")?;
    if digest(&body) != hash {
        return Err("Snapshot integrity failure".into());
    }
    let mut snap: Value = serde_json::from_str(&body).map_err(|_| "Invalid snapshot")?;
    if snap["project"] != project {
        return Err("Wrong project".into());
    }
    snap["id"] = json!(id);
    snap["digest"] = json!(hash);
    Ok(snap)
}

pub(super) fn restore(
    tx: &Connection,
    project: &str,
    input: &Value,
    state: &mut Value,
) -> Result<()> {
    let snap = frozen(tx, project, input, "backup")?;
    freeze(tx, project, state, "backup")?;
    *state = snap["state"].clone();
    write(tx, snap["draft"].as_str().ok_or("Invalid backup")?)?;
    tx.execute("DELETE FROM receipts", []).map_err(sql)?;
    for r in snap["receipts"].as_array().ok_or("Invalid backup")? {
        tx.execute(
            "INSERT INTO receipts VALUES(?,?,?)",
            params![r[0].as_str(), r[1].as_str(), r[2].as_i64()],
        )
        .map_err(sql)?;
    }
    state["signoff"] = json!("");
    state["ready"] = json!(false);
    calculate(state);

    Ok(())
}
pub(super) fn export(tx: &Connection, dir: &Path, project: &str, input: &Value) -> Result<String> {
    let mut snap = frozen(tx, project, input, "snapshot")?;
    snap["redacted"] = json!(input["redacted"] != false);
    let kind = field(input, "kind")?;
    let contents = reports::render(&snap, kind)?;
    if dir.is_symlink() {
        return Err("Unsafe report directory".into());
    }
    std::fs::create_dir_all(dir).map_err(|_| "Cannot create export directory")?;
    let file = dir.join(format!(
        "SS{}-{}-{}.html",
        input["id"],
        kind,
        chrono::Utc::now().timestamp_micros()
    ));
    let mut f = std::fs::File::create_new(&file).map_err(|_| "Cannot create file")?;
    f.write_all(contents.as_bytes())
        .and_then(|_| f.sync_all())
        .map_err(|_| "Cannot finish export")?;
    Ok(file.display().to_string())
}
