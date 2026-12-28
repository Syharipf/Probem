use super::storage::{read, sql, write};
use crate::domain::*;
use crate::reports;
use rusqlite::{params, Connection, OptionalExtension};
use serde_json::{json, Value};
use std::collections::BTreeMap;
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

pub(super) fn previous_trace(db: &Connection, project: &str, revision: &Value) -> Result<Value> {
    let revision = revision.as_i64().ok_or("Invalid revision")?;
    let id = db
        .query_row(
            "SELECT id FROM frozen WHERE kind='snapshot' AND json_valid(body)
         AND json_extract(body,'$.project')=?1
         AND json_extract(body,'$.state.revision')<?2
         ORDER BY json_extract(body,'$.state.revision') DESC,
             coalesce(length(json_extract(body,'$.state.signoff')),0)>0 DESC, id DESC LIMIT 1",
            params![project, revision],
            |row| row.get::<_, i64>(0),
        )
        .optional()
        .map_err(sql)?;
    let Some(id) = id else {
        return Ok(Value::Null);
    };
    trace_snapshot(db, project, id)
}

pub(super) fn coverage_trend(db: &Connection, project: &str, revision: &Value) -> Result<Value> {
    let revision = revision.as_i64().ok_or("Invalid revision")?;
    let mut stmt = db
        .prepare(
            "SELECT id FROM (
            SELECT id, json_extract(body,'$.state.revision') AS revision,
              row_number() OVER (
                PARTITION BY json_extract(body,'$.state.revision')
                ORDER BY coalesce(length(json_extract(body,'$.state.signoff')),0)>0 DESC, id DESC
              ) AS preference
            FROM frozen WHERE kind='snapshot' AND json_valid(body)
              AND json_extract(body,'$.project')=?1
              AND json_extract(body,'$.state.revision')<?2
        ) WHERE preference=1 ORDER BY revision DESC LIMIT 10",
        )
        .map_err(sql)?;
    let ids = stmt
        .query_map(params![project, revision], |row| row.get::<_, i64>(0))
        .map_err(sql)?
        .collect::<std::result::Result<Vec<_>, _>>()
        .map_err(sql)?;
    let mut snapshots = Vec::new();
    let mut bytes = 0;
    for id in ids {
        let snapshot = trace_snapshot(db, project, id)?;
        bytes += snapshot.to_string().len();
        if bytes > 16 * 1024 * 1024 {
            break;
        }
        snapshots.push(snapshot);
    }
    snapshots.reverse();
    Ok(json!(snapshots))
}

fn trace_snapshot(db: &Connection, project: &str, id: i64) -> Result<Value> {
    let snapshot = frozen(db, project, &json!({"id":id}), "snapshot")?;
    let state = &snapshot["state"];
    Ok(json!({
        "at":snapshot["at"], "revision":state["revision"], "build":state["build"],
        "items":state["requirements"], "attempts":state["attempts"],
        "cases":state["cases"], "defects":state["defects"],
    }))
}

fn snapshot_rows<'a>(state: &'a Value, key: &str) -> BTreeMap<u64, &'a Value> {
    state[key]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(|row| row["id"].as_u64().map(|id| (id, row)))
        .collect()
}

pub(super) fn closure_inspect(
    db: &Connection,
    project: &str,
    live: &Value,
    input: &Value,
) -> Result<Value> {
    let kind = match input["kind"].as_str() {
        Some(kind @ ("snapshot" | "backup")) => kind,
        _ => return Err("Select a backup or report snapshot".into()),
    };
    let snapshot = frozen(db, project, input, kind)?;
    if kind == "backup" {
        let draft = snapshot["draft"].as_str().ok_or("Invalid backup draft")?;
        let receipts = snapshot["receipts"]
            .as_array()
            .ok_or("Invalid backup receipts")?;
        if !receipts.iter().all(|row| {
            row.as_array().is_some_and(|values| values.len() == 3)
                && row[0].is_string()
                && row[1].is_string()
                && row[2].is_i64()
        }) {
            return Err("Invalid backup receipt".into());
        }
        if draft.len() > 65536 {
            return Err("Invalid backup draft".into());
        }
    }
    let state = &snapshot["state"];
    if !state["revision"].is_u64()
        || !state["requirements"].is_array()
        || !state["cases"].is_array()
    {
        return Err("Invalid saved workspace".into());
    }
    let previous = input["against"]
        .as_i64()
        .map(|id| frozen(db, project, &json!({"id":id}), kind))
        .transpose()?;
    let before = previous
        .as_ref()
        .map_or(live, |previous| &previous["state"]);
    let changes: Vec<_> = ["requirements", "cases", "attempts", "defects"].into_iter()
        .map(|key| {
            let old = snapshot_rows(before, key);
            let new = snapshot_rows(state, key);
            json!({
                "section":key,
                "added":new.keys().filter(|id| !old.contains_key(id)).count(),
                "removed":old.keys().filter(|id| !new.contains_key(id)).count(),
                "changed":new.iter().filter(|(id, value)| old.get(id).is_some_and(|row| row != *value)).count(),
            })
        }).collect();
    let redacted = kind == "backup" || input["redacted"] != false;
    let notes = closure_release_notes(state, redacted)?;
    let html = if kind == "snapshot" {
        input["report"]
            .as_str()
            .map(|report| {
                let mut view = snapshot.clone();
                view["redacted"] = json!(redacted);
                reports::render(&view, report)
                    .map(|html| (html.len() <= 2 * 1024 * 1024).then_some(html))
            })
            .transpose()?
            .flatten()
    } else {
        None
    };
    Ok(json!({
        "id":snapshot["id"], "at":snapshot["at"], "digest":snapshot["digest"],
        "revision":state["revision"], "version":state["version"], "decision":state["decision"],
        "build":if redacted { json!("") } else { state["build"].clone() },
        "ready":state["ready"], "signed":state["signoff"].as_str().is_some_and(|text| !text.is_empty()),
        "metrics":state["metrics"], "changes":changes, "notes":notes,
        "rows": state["closureChecks"].as_array().map(|rows| rows.iter().map(|row| {
            json!({"rule":row["rule"], "status":row["status"]})
        }).take(100).collect::<Vec<_>>()).unwrap_or_default(),
        "againstRevision":before["revision"], "against":previous.as_ref().map(|row| row["id"].clone()),
        "planningChanged":before["planning"] != state["planning"],
        "repositoryChanged":before["catalog"] != state["catalog"],
        "redacted":redacted, "html":html, "liveVersion":live["version"],
    }))
}

pub(super) fn restore(
    tx: &Connection,
    project: &str,
    input: &Value,
    state: &mut Value,
) -> Result<()> {
    if input.get("reviewedVersion").is_some() && input["reviewedVersion"] != state["version"] {
        return Err(
            "The workspace changed after the restore preview. Verify the backup again.".into(),
        );
    }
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
    if f.write_all(contents.as_bytes())
        .and_then(|_| f.sync_all())
        .is_err()
    {
        let _ = std::fs::remove_file(&file);
        return Err("Cannot finish export".into());
    }
    let checksum = file.with_extension("html.sha256");
    let sidecar = std::fs::File::create_new(&checksum);
    let mut sidecar = match sidecar {
        Ok(sidecar) => sidecar,
        Err(_) => {
            let _ = std::fs::remove_file(&file);
            return Err("Cannot create report checksum".into());
        }
    };
    let fingerprint = format!(
        "{}  {}\n",
        digest(&contents),
        file.file_name().unwrap_or_default().to_string_lossy()
    );
    if sidecar
        .write_all(fingerprint.as_bytes())
        .and_then(|_| sidecar.sync_all())
        .is_err()
    {
        let _ = std::fs::remove_file(&checksum);
        let _ = std::fs::remove_file(&file);
        return Err("Cannot finish report checksum".into());
    }
    Ok(file.display().to_string())
}

#[cfg(test)]
mod closure_tests {
    use super::*;

    #[test]
    fn inspection_verifies_snapshot_and_compares_saved_rows() {
        let db = Connection::open_in_memory().unwrap();
        db.execute_batch(
            "CREATE TABLE frozen(id INTEGER PRIMARY KEY, at TEXT, digest TEXT, body TEXT, kind TEXT);
             CREATE TABLE draft(id INTEGER PRIMARY KEY, body TEXT);
             CREATE TABLE receipts(key TEXT, digest TEXT, job INTEGER);",
        ).unwrap();
        let mut live = new_state();
        live["build"] = json!("internal-build-name");
        calculate(&mut live);
        freeze(&db, "P1", &live, "snapshot").unwrap();
        freeze(&db, "P1", &live, "backup").unwrap();
        let preview = closure_inspect(
            &db,
            "P1",
            &live,
            &json!({"kind":"snapshot","id":1,"report":"closure"}),
        )
        .unwrap();
        assert_eq!(preview["build"], "");
        assert_eq!(preview["redacted"], true);
        assert!(!preview["html"]
            .as_str()
            .unwrap()
            .contains("internal-build-name"));
        let export_dir = tempfile::tempdir().unwrap();
        let report = export(
            &db,
            export_dir.path(),
            "P1",
            &json!({"kind":"closure","id":1}),
        )
        .unwrap();
        let report = std::path::PathBuf::from(report);
        let html = std::fs::read_to_string(&report).unwrap();
        assert!(
            std::fs::read_to_string(report.with_extension("html.sha256"))
                .unwrap()
                .starts_with(&digest(&html))
        );
        let backup = closure_inspect(&db, "P1", &live, &json!({"kind":"backup","id":2})).unwrap();
        assert_eq!(backup["revision"], 1);
        assert!(restore(&db, "P1", &json!({"id":2,"reviewedVersion":90}), &mut live).is_err());
        db.execute("UPDATE frozen SET digest='wrong' WHERE id=2", [])
            .unwrap();
        assert!(closure_inspect(&db, "P1", &live, &json!({"kind":"backup","id":2})).is_err());
    }
}
