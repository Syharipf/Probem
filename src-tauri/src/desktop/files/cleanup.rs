use super::*;
use std::collections::{BTreeMap, HashSet};

const ERROR: &str = "Cannot verify attachment references. No files were selected.";

fn references(value: &Value, used: &mut HashSet<String>) {
    match value {
        Value::Object(fields) => {
            for (key, child) in fields {
                if key == "attachments" {
                    if let Some(ids) = child.as_array() {
                        used.extend(ids.iter().filter_map(Value::as_str).map(str::to_owned));
                    }
                } else {
                    references(child, used);
                }
            }
        }
        Value::Array(rows) => {
            for row in rows {
                references(row, used);
            }
        }
        _ => {}
    }
}

fn unused(db: &Connection, directory: &Path) -> Result<BTreeMap<String, u64>> {
    let mut files = BTreeMap::new();
    if directory.is_symlink() {
        return Err(INVALID.into());
    }
    if !directory.try_exists().map_err(|_| ERROR)? {
        return Ok(files);
    }
    let mut used = HashSet::new();
    let mut query = db
        .prepare("SELECT body FROM live UNION ALL SELECT body FROM frozen")
        .map_err(|_| ERROR)?;
    let records = query
        .query_map([], |row| row.get::<_, String>(0))
        .map_err(|_| ERROR)?;
    for record in records {
        let body: Value = serde_json::from_str(&record.map_err(|_| ERROR)?).map_err(|_| ERROR)?;
        references(&body, &mut used);
        if let Some(draft) = body["draft"].as_str().filter(|s| !s.is_empty()) {
            if let Ok(value) = serde_json::from_str(draft) {
                references(&value, &mut used);
            }
        }
    }
    let draft: String = db
        .query_row(
            "SELECT coalesce((SELECT body FROM draft WHERE id=1),'')",
            [],
            |r| r.get(0),
        )
        .map_err(|_| ERROR)?;
    for entry in fs::read_dir(directory).map_err(|_| ERROR)? {
        let entry = entry.map_err(|_| ERROR)?;
        let Ok(id) = entry.file_name().into_string() else {
            continue;
        };
        if used.contains(&id) || draft.contains(&id) || attachment_path(directory, &id).is_err() {
            continue;
        }
        files.insert(id, entry.metadata().map_err(|_| ERROR)?.len());
    }
    Ok(files)
}

pub(super) fn run(action: FileAction<'_>, op: &str, input: &Value) -> Result<Value> {
    let tx = action
        .db
        .transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)
        .map_err(|_| ERROR)?;
    let role = authorize(&tx, action.project, action.token)?;
    if !matches!(role.as_str(), "lead" | "personal") {
        return Err("Only the project owner or QA lead can clean attachments.".into());
    }
    let files = unused(&tx, action.directory)?;
    if op == "unused_attachments" {
        return Ok(json!(files));
    }
    let requested: BTreeMap<String, u64> =
        serde_json::from_value(input["files"].clone()).map_err(|_| INVALID)?;
    if requested.is_empty()
        || requested
            .iter()
            .any(|(id, size)| files.get(id) != Some(size))
    {
        return Err("Attachment references changed. Scan again before deleting.".into());
    }
    let mut removed = 0;
    for id in requested.keys() {
        if attachment_path(action.directory, id).is_ok_and(|path| fs::remove_file(path).is_ok()) {
            removed += 1;
        }
    }
    log(&tx, &role, op, &format!("{removed} files deleted"))?;
    tx.commit()
        .map_err(|_| "Check the attachment folder. Could not record cleanup.")?;
    Ok(json!(removed))
}

#[test]
fn cleanup_preserves_archived_evidence_backups_and_unknown_files() {
    let dir = tempfile::tempdir().unwrap();
    let db = Connection::open_in_memory().unwrap();
    db.execute_batch("CREATE TABLE live(body TEXT); CREATE TABLE frozen(body TEXT); CREATE TABLE draft(id INTEGER, body TEXT);").unwrap();
    let ids: Vec<_> = (0..4)
        .map(|_| store_attachment(dir.path(), "image.png", b"img").unwrap())
        .collect();
    let state = json!({"requirements":[{"archived":true,"attachments":[ids[0]]}],"defects":[{"attachments":[ids[1]]}]});
    db.execute("INSERT INTO live VALUES (?)", [state.to_string()])
        .unwrap();
    db.execute(
        "INSERT INTO frozen VALUES (?)",
        [json!({"state":{"requirements":[{"attachments":[ids[2]]}]}}).to_string()],
    )
    .unwrap();
    fs::write(dir.path().join("README"), "keep").unwrap();
    assert_eq!(
        unused(&db, dir.path()).unwrap(),
        BTreeMap::from([(ids[3].as_str().unwrap().to_owned(), 3)])
    );
}

#[test]
fn rechecks_references_before_removing_only_confirmed_files() {
    let dir = tempfile::tempdir().unwrap();
    let workspace = dir.path().join("P1");
    std::fs::create_dir(&workspace).unwrap();
    let mut db = Connection::open(workspace.join("workspace.sqlite")).unwrap();
    crate::accounts::attach(&db, dir.path()).unwrap();
    db.execute_batch(
        "CREATE TABLE live(body TEXT);
         CREATE TABLE frozen(body TEXT);
         CREATE TABLE draft(id INTEGER, body TEXT);
         CREATE TABLE users(role TEXT);
         CREATE TABLE history(at TEXT,role TEXT,op TEXT,detail TEXT);",
    )
    .unwrap();
    let id = store_attachment(dir.path(), "old.txt", b"old").unwrap();
    let action = |db: &mut Connection, op: &str, input: &Value| {
        run(
            FileAction {
                db,
                project: "P1",
                token: "",
                directory: dir.path(),
            },
            op,
            input,
        )
    };
    let preview = action(&mut db, "unused_attachments", &Value::Null).unwrap();
    let confirmation = json!({"files":preview});
    db.execute(
        "INSERT INTO live VALUES (?)",
        [json!({"attachments":[id]}).to_string()],
    )
    .unwrap();
    assert!(action(&mut db, "delete_unused_attachments", &confirmation).is_err());
    let path = attachment_path(dir.path(), id.as_str().unwrap()).unwrap();
    db.execute("DELETE FROM live", []).unwrap();
    let another = store_attachment(dir.path(), "new.txt", b"new").unwrap();
    assert_eq!(
        action(&mut db, "delete_unused_attachments", &confirmation).unwrap(),
        1
    );
    assert!(!path.exists());
    assert!(attachment_path(dir.path(), another.as_str().unwrap()).is_ok());
}
