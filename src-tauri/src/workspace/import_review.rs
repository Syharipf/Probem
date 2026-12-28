use super::*;
use std::collections::{BTreeMap, HashSet};

const LIMIT: usize = 4 * 1024 * 1024;

fn reports(db: &Connection) -> Result<()> {
    db.execute_batch(
        "CREATE TABLE IF NOT EXISTS import_previews(
          id TEXT PRIMARY KEY, session TEXT NOT NULL, version TEXT NOT NULL,
          format TEXT NOT NULL, raw TEXT NOT NULL, expires INTEGER NOT NULL);
         CREATE TABLE IF NOT EXISTS source_reports(
          job INTEGER PRIMARY KEY, format TEXT NOT NULL, build TEXT NOT NULL,
          revision INTEGER NOT NULL, content_hash TEXT NOT NULL, raw TEXT NOT NULL);",
    )
    .map_err(sql)
}

pub(crate) fn review(
    db: &mut Connection,
    owner: &str,
    format: &str,
    raw: &str,
    version: &Value,
) -> Result<Value> {
    if raw.is_empty() || raw.len() > LIMIT {
        return Err("Report must be between 1 byte and 4 MiB".into());
    }
    let state = live(db)?;
    if state["version"] != *version {
        return Err("Workspace changed. Reload before previewing".into());
    }
    let items = plugins::parse(format, raw)?;
    let id = uuid::Uuid::new_v4().to_string();
    let tx = db.transaction().map_err(sql)?;
    reports(&tx)?;
    let time = chrono::Utc::now().timestamp();
    tx.execute(
        "DELETE FROM import_previews WHERE expires<=?1 OR session=?2",
        params![time, owner],
    )
    .map_err(sql)?;
    let count: u32 = tx
        .query_row("SELECT count(*) FROM import_previews", [], |r| r.get(0))
        .map_err(sql)?;
    if count >= 32 {
        return Err("Too many pending report previews".into());
    }
    tx.execute(
        "INSERT INTO import_previews VALUES(?1,?2,?3,?4,?5,?6)",
        params![id, owner, version.to_string(), format, raw, time + 15 * 60],
    )
    .map_err(sql)?;
    let duplicate = duplicate(&tx, &state, format, raw)?;
    let cases = state["cases"].as_array().map(Vec::as_slice).unwrap_or(&[]);
    let mut keys = BTreeMap::<String, Vec<String>>::new();
    for item in items {
        keys.entry(item.key).or_default().push(item.status);
    }
    let rows:Vec<_>=keys.into_iter().map(|(key,statuses)|{
        let found=cases.iter().find(|case|case["key"]==key);
        let variant=key.rsplit_once("::").and_then(|(base,id)|cases.iter().find(|case|
            case["key"]==base && case["datasetIds"].as_array().is_some_and(|ids|ids.iter().any(|entry|entry==id))));
        json!({"key":key,"statuses":statuses,"caseId":found.or(variant).map(|c|c["id"].clone()),"attempts":statuses.len()})
    }).collect();
    tx.commit().map_err(sql)?;
    Ok(json!({"id":id,"rows":rows,"duplicate":duplicate,"version":version}))
}

pub(crate) fn content(
    db: &Connection,
    owner: &str,
    id: &str,
    version: &Value,
    format: &str,
) -> Result<String> {
    reports(db)?;
    db.query_row("SELECT raw FROM import_previews WHERE id=?1 AND session=?2 AND version=?3 AND format=?4 AND expires>?5",
        params![id,owner,version.to_string(),format,chrono::Utc::now().timestamp()],|r|r.get(0))
        .optional().map_err(sql)?.ok_or_else(||"Report preview expired or changed. Choose the report again.".into())
}

pub(super) fn duplicate(
    db: &Connection,
    state: &Value,
    format: &str,
    raw: &str,
) -> Result<Option<i64>> {
    reports(db)?;
    db.query_row("SELECT job FROM source_reports WHERE format=?1 AND build=?2 AND revision=?3 AND content_hash=?4 LIMIT 1",
        params![format,state["build"].as_str().unwrap_or_default(),state["revision"].as_i64(),digest(raw)],|r|r.get(0)).optional().map_err(sql)
}

pub(super) fn retain(
    db: &Connection,
    job: i64,
    state: &Value,
    format: &str,
    raw: &str,
) -> Result<()> {
    reports(db)?;
    let bytes: i64 = db
        .query_row(
            "SELECT coalesce(sum(length(cast(raw AS BLOB))),0) FROM source_reports",
            [],
            |r| r.get(0),
        )
        .map_err(sql)?;
    if bytes.saturating_add(raw.len() as i64) > 256 * 1024 * 1024 {
        return Err("Original report archive reached 256 MiB".into());
    }
    db.execute(
        "INSERT INTO source_reports VALUES(?1,?2,?3,?4,?5,?6)",
        params![
            job,
            format,
            state["build"].as_str().unwrap_or_default(),
            state["revision"].as_i64(),
            digest(raw),
            raw
        ],
    )
    .map_err(sql)?;
    Ok(())
}

pub(crate) fn sources(db: &Connection) -> Result<Value> {
    reports(db)?;
    let mut query=db.prepare("SELECT job,format,build,revision,content_hash,length(cast(raw AS BLOB)) FROM source_reports ORDER BY job DESC LIMIT 200").map_err(sql)?;
    let rows=query.query_map([],|row|Ok(json!({"id":row.get::<_,i64>(0)?,"format":row.get::<_,String>(1)?,
        "build":row.get::<_,String>(2)?,"revision":row.get::<_,i64>(3)?,"checksum":row.get::<_,String>(4)?,
        "bytes":row.get::<_,i64>(5)?}))).map_err(sql)?.collect::<rusqlite::Result<Vec<_>>>().map_err(sql)?;
    Ok(json!(rows))
}

pub(crate) fn report(db: &Connection, id: i64) -> Result<String> {
    reports(db)?;
    let (content, hash): (String, String) = db
        .query_row(
            "SELECT raw,content_hash FROM source_reports WHERE job=?1",
            [id],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .optional()
        .map_err(sql)?
        .ok_or("Original report not found")?;
    if digest(&content) != hash {
        return Err("Original report checksum mismatch".into());
    }
    Ok(content)
}

pub(crate) struct ReportArtifact {
    pub name: String,
    pub mime: &'static str,
    pub content: Vec<u8>,
}

pub(crate) fn artifacts(db: &Connection, id: i64) -> Result<Vec<ReportArtifact>> {
    use base64::Engine;
    reports(db)?;
    let format: String = db
        .query_row(
            "SELECT format FROM source_reports WHERE job=?1",
            [id],
            |row| row.get(0),
        )
        .optional()
        .map_err(sql)?
        .ok_or("Original report not found")?;
    if format != "pw" {
        return Ok(Vec::new());
    }
    let value: Value =
        serde_json::from_str(&report(db, id)?).map_err(|_| "Invalid Playwright report")?;
    let mut suites: Vec<&Value> = value["suites"]
        .as_array()
        .into_iter()
        .flatten()
        .rev()
        .collect();
    let mut output = Vec::new();
    let mut bytes = 0;
    while let Some(suite) = suites.pop() {
        suites.extend(suite["suites"].as_array().into_iter().flatten().rev());
        for artifact in child_rows(suite, "specs")
            .flat_map(|spec| child_rows(spec, "tests"))
            .flat_map(|test| child_rows(test, "results"))
            .flat_map(|result| child_rows(result, "attachments"))
        {
            let Some(body) = artifact["body"]
                .as_str()
                .filter(|value| value.len() <= 1_400_000)
            else {
                continue;
            };
            let Ok(content) = base64::engine::general_purpose::STANDARD.decode(body) else {
                continue;
            };
            if content.is_empty() || content.len() > 1024 * 1024 {
                continue;
            }
            let (mime, name) = match artifact["contentType"].as_str() {
                Some("image/png") if content.starts_with(b"\x89PNG\r\n\x1a\n") => {
                    ("image/png", "screenshot.png")
                }
                Some("application/zip") if content.starts_with(b"PK\x03\x04") => {
                    ("application/zip", "trace.zip")
                }
                _ => continue,
            };
            bytes += content.len();
            if bytes > 2 * 1024 * 1024 || output.len() >= 12 {
                return Ok(output);
            }
            output.push(ReportArtifact {
                name: format!("J{id}-{}-{name}", output.len() + 1),
                mime,
                content,
            });
        }
    }
    Ok(output)
}

fn child_rows<'a>(row: &'a Value, field: &str) -> impl Iterator<Item = &'a Value> {
    row[field].as_array().into_iter().flatten()
}

pub(super) fn mappings(
    items: &mut Vec<ImportedAttempt>,
    data: &Value,
    state: &Value,
) -> Result<()> {
    apply_mappings(items, data, state)?;
    if data["skipUnmapped"] == true {
        let cases = state["cases"].as_array().map(Vec::as_slice).unwrap_or(&[]);
        items.retain(|entry| {
            cases.iter().any(|case| {
                case["key"] == entry.key
                    || entry.key.rsplit_once("::").is_some_and(|(key, id)| {
                        case["key"] == key
                            && case["datasetIds"]
                                .as_array()
                                .is_some_and(|ids| ids.iter().any(|entry| entry == id))
                    })
            })
        });
    }
    Ok(())
}

fn apply_mappings(items: &mut [ImportedAttempt], data: &Value, state: &Value) -> Result<()> {
    let Some(map) = data.get("mapping") else {
        return Ok(());
    };
    let map = map
        .as_object()
        .filter(|map| map.len() <= 10000)
        .ok_or("Invalid report mappings")?;
    let cases = state["cases"].as_array().map(Vec::as_slice).unwrap_or(&[]);
    let mut replacements = BTreeMap::new();
    let original: HashSet<_> = items.iter().map(|entry| entry.key.as_str()).collect();
    for (key, selection) in map {
        if !original.contains(key.as_str()) {
            return Err("Report mapping contains an unknown source key".into());
        }
        let test = cases
            .iter()
            .find(|test| test["id"] == selection["caseId"])
            .ok_or("Unknown mapped test case")?;
        let key_value = test["key"].as_str().ok_or("Invalid mapped test case")?;
        let target = if let Some(dataset) = selection["datasetId"].as_str() {
            if !test["datasetIds"]
                .as_array()
                .is_some_and(|ids| ids.iter().any(|id| id == dataset))
            {
                return Err("Choose a dataset linked to the mapped test case".into());
            }
            format!("{key_value}::{dataset}")
        } else {
            key_value.to_owned()
        };
        replacements.insert(key.clone(), target);
    }
    let mut unique = HashSet::new();
    if original.iter().any(|entry| {
        !unique.insert(
            replacements
                .get(*entry)
                .map(String::as_str)
                .unwrap_or(entry),
        )
    }) {
        return Err("Two report entries map to the same case and dataset".into());
    }
    for item in items {
        if let Some(target) = replacements.get(&item.key) {
            item.key = target.clone();
        }
    }
    Ok(())
}
