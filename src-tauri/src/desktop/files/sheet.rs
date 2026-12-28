use crate::domain::Result;
use roxmltree::{Document, Node, ParsingOptions};
use serde_json::{json, Value};
use std::{
    borrow::Cow,
    collections::HashSet,
    io::{Cursor, Read},
};

const COLUMNS: [&str; 13] = [
    "id",
    "title",
    "description",
    "kind",
    "priority",
    "module",
    "source",
    "assignee",
    "status",
    "category",
    "feature",
    "sourceType",
    "tags",
];
const BAD: &str = "Invalid requirements table. Check the header and cell values.";
const LIMIT: &str = "Import limit exceeded (1000 rows, 4096 bytes per field).";
const XLSX: &str = "Invalid XLSX. Use a single, plain text worksheet without formulas.";

fn xml(source: &str) -> Result<Document<'_>> {
    Document::parse_with_options(
        source,
        ParsingOptions {
            allow_dtd: false,
            nodes_limit: 100_000,
        },
    )
    .map_err(|_| XLSX.into())
}
fn xml_part(zip: &mut zip::ZipArchive<Cursor<&[u8]>>, key: &str) -> Result<String> {
    const MAX: u64 = 8 * 1024 * 1024;
    let mut raw = String::new();
    zip.by_name(key)
        .map_err(|_| XLSX)?
        .take(MAX + 1)
        .read_to_string(&mut raw)
        .map_err(|_| XLSX)?;
    if raw.len() as u64 > MAX {
        return Err(LIMIT.into());
    }
    Ok(raw)
}
fn text(node: Node) -> String {
    node.descendants()
        .filter(|n| n.has_tag_name("t"))
        .filter_map(|n| n.text())
        .collect()
}
fn xlsx_rows(bytes: &[u8]) -> Result<Vec<Vec<String>>> {
    let mut zip = zip::ZipArchive::new(Cursor::new(bytes)).map_err(|_| XLSX)?;
    if zip
        .file_names()
        .flatten()
        .filter(|name| name.starts_with("xl/worksheets/") && name.ends_with(".xml"))
        .count()
        != 1
    {
        return Err(XLSX.into());
    }
    let strings = if zip
        .file_names()
        .flatten()
        .any(|n| n == "xl/sharedStrings.xml")
    {
        let source = xml_part(&mut zip, "xl/sharedStrings.xml")?;
        let doc = xml(&source)?;
        doc.root_element()
            .children()
            .filter(|n| n.has_tag_name("si"))
            .map(text)
            .collect::<Vec<_>>()
    } else {
        Vec::new()
    };
    let source = xml_part(&mut zip, "xl/worksheets/sheet1.xml")?;
    let doc = xml(&source)?;
    let mut rows = Vec::new();
    let mut total = 0;
    for row in doc.descendants().filter(|n| n.has_tag_name("row")) {
        if rows.len() >= 1001 {
            return Err(LIMIT.into());
        }
        let mut fields = Vec::new();
        for c in row.children().filter(|n| n.has_tag_name("c")) {
            if c.children().any(|n| n.has_tag_name("f")) {
                return Err(XLSX.into());
            }
            let address = c.attribute("r").ok_or(XLSX)?;
            let col = *address.as_bytes().first().ok_or(XLSX)?;
            if col.wrapping_sub(b'A') as usize >= COLUMNS.len()
                || address[1..].parse::<usize>().is_err()
            {
                return Err(BAD.into());
            }
            let index = (col - b'A') as usize;
            if index < fields.len() {
                return Err(XLSX.into());
            }
            fields.resize(index, String::new());
            let raw = c
                .children()
                .find(|n| n.has_tag_name("v"))
                .and_then(|v| v.text())
                .unwrap_or_default();
            let value = match c.attribute("t") {
                Some("s") => {
                    let value = strings
                        .get(raw.parse::<usize>().map_err(|_| XLSX)?)
                        .ok_or(XLSX)?;
                    if value.len() > 4096 {
                        return Err(LIMIT.into());
                    }
                    value.clone()
                }
                Some("inlineStr") => text(c),
                Some("str" | "n" | "b") | None => raw.to_owned(),
                _ => return Err(XLSX.into()),
            };
            total += value.len();
            if total > 4 * 1024 * 1024 || value.len() > 4096 {
                return Err(LIMIT.into());
            }
            fields.push(value)
        }
        rows.push(fields)
    }
    Ok(rows)
}

pub fn raw(bytes: &[u8], format: &str) -> Result<Vec<Vec<String>>> {
    match format {
        "csv" => {
            let mut reader = csv::ReaderBuilder::new()
                .has_headers(false)
                .from_reader(bytes);
            let mut rows = Vec::new();
            for r in reader.records() {
                let row = r.map_err(|_| BAD)?;
                if row.len() > COLUMNS.len() || rows.len() >= 1001 {
                    return Err(LIMIT.into());
                }
                rows.push(row.iter().map(str::to_owned).collect())
            }
            Ok(rows)
        }
        "xlsx" => xlsx_rows(bytes),
        _ => Err("Choose CSV or XLSX.".into()),
    }
}

pub fn import(bytes: &[u8], format: &str) -> Result<Value> {
    let mut rows = raw(bytes, format)?.into_iter();
    let headers: Vec<_> = rows
        .next()
        .ok_or(BAD)?
        .iter()
        .map(|h| {
            COLUMNS
                .iter()
                .copied()
                .find(|name| name.eq_ignore_ascii_case(h.trim()))
                .ok_or(BAD)
        })
        .collect::<std::result::Result<_, _>>()?;
    if !headers.contains(&"title") || headers.iter().collect::<HashSet<_>>().len() != headers.len()
    {
        return Err(BAD.into());
    }
    let mut items = Vec::new();
    for row in rows {
        if row.len() > headers.len() {
            return Err(BAD.into());
        }
        if row.iter().all(|value| value.trim().is_empty()) {
            continue;
        }
        let mut item = json!({});
        for (&key, value) in headers.iter().zip(row) {
            if value.len() > 4096 {
                return Err(LIMIT.into());
            }
            if !value.trim().is_empty() {
                item[key] = if key == "id" {
                    let raw = value.trim();
                    let id = raw
                        .strip_prefix("REQ-")
                        .unwrap_or(raw)
                        .parse::<u64>()
                        .ok()
                        .filter(|id| (1..=9_007_199_254_740_991).contains(id))
                        .ok_or(
                            "Enter a valid requirement ID or leave it blank for a new record.",
                        )?;
                    json!(id)
                } else if key == "tags" {
                    json!(serde_json::from_str::<Vec<String>>(value.trim())
                        .map_err(|_| "Tags must be a JSON array of strings.")?)
                } else {
                    json!(value.trim())
                };
            }
        }
        if item["title"].is_null() {
            return Err("Every row must have a title.".into());
        }
        items.push(item)
    }
    if items.is_empty() {
        return Err("No requirements found.".into());
    }
    Ok(Value::Array(items))
}

fn protect_formula(value: &str) -> String {
    if value
        .trim_start()
        .starts_with(['=', '+', '-', '@', '＝', '＋', '－', '＠'])
        || value.starts_with(['\t', '\r', '\n'])
    {
        format!("'{value}")
    } else {
        value.into()
    }
}

pub fn export(state: &Value, data: &Value, format: &str) -> Result<Vec<u8>> {
    let ids: HashSet<u64> = data["ids"]
        .as_array()
        .ok_or(BAD)?
        .iter()
        .map(|v| v.as_u64().ok_or(BAD))
        .collect::<std::result::Result<_, _>>()?;
    if ids.is_empty() {
        return Err("Choose requirements to export.".into());
    }
    let mut rows = vec![COLUMNS.map(Cow::Borrowed)];
    for item in state["requirements"].as_array().ok_or(BAD)? {
        if ids.contains(&item["id"].as_u64().ok_or(BAD)?) {
            rows.push(COLUMNS.map(|name| {
                if name == "id" {
                    Cow::Owned(format!("REQ-{:03}", item[name].as_u64().unwrap()))
                } else if name == "tags"
                    && item[name].as_array().is_some_and(|tags| !tags.is_empty())
                {
                    Cow::Owned(item[name].to_string())
                } else {
                    Cow::Borrowed(item[name].as_str().unwrap_or_default())
                }
            }))
        }
    }
    if rows.len() != ids.len() + 1 {
        return Err("Unknown requirement.".into());
    }
    match format {
        "csv" => {
            let mut writer = csv::Writer::from_writer(Vec::new());
            for row in rows {
                writer
                    .write_record(row.map(|value| protect_formula(&value)))
                    .map_err(|_| BAD)?
            }
            writer.into_inner().map_err(|_| BAD.into())
        }
        "xlsx" => {
            let mut book = rust_xlsxwriter::Workbook::new();
            let sheet = book.add_worksheet();
            for (r, row) in rows.into_iter().enumerate() {
                for (col, value) in row.iter().enumerate() {
                    sheet
                        .write_string(r as u32, col as u16, value.as_ref())
                        .map_err(|_| BAD)?;
                }
            }
            book.save_to_buffer().map_err(|_| BAD.into())
        }
        _ => Err("Choose CSV or XLSX.".into()),
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn roundtrip() {
        let state = json!({"requirements":[{"id":1,"title":"日本, Checkout","module":"Payment","assignee":"A & B","feature":"Cart","category":"Transaction","sourceType":"PRD","tags":["A, B","x;y","日本"],"dependencies":[2],"description":"line1\nline2"},{"id":2,"title":"=1+1"}]});
        for format in ["csv", "xlsx"] {
            let bytes = export(&state, &json!({"ids":[1,2]}), format).unwrap();
            let imported = import(&bytes, format).unwrap();
            assert_eq!(imported[0]["id"], 1);
            assert!(imported[0].get("dependencies").is_none());
            for key in [
                "title",
                "description",
                "assignee",
                "module",
                "feature",
                "category",
                "sourceType",
                "tags",
            ] {
                assert_eq!(state["requirements"][0][key], imported[0][key])
            }
            assert_eq!(
                imported[1]["title"],
                if format == "csv" { "'=1+1" } else { "=1+1" }
            );
        }
    }
    #[test]
    fn raw_keeps_header() {
        for format in ["csv", "xlsx"] {
            let bytes = export(&json!({"requirements":[{"id":1,"title":"=1+1"}]}), &json!({"ids":[1]}), format).unwrap();
            let rows = raw(&bytes, format).unwrap();
            assert_eq!(rows.len(), 2);
            assert_eq!(rows[0][0], "id");
            assert_eq!(rows[1][1], if format == "csv" { "'=1+1" } else { "=1+1" });
        }
        assert!(raw(b"", "csv").unwrap().is_empty());
        assert!(raw(b"invalid", "xlsx").is_err());
    }
    #[test]
    fn legacy_headers() {
        let rows=import(b"title,description,kind,priority,module,source,assignee,status\nBuy,,Functional,High,Cart,,Ayu,Draft", "csv").unwrap();
        assert_eq!(rows[0]["title"], "Buy");
        assert!(rows[0].get("tags").is_none());
    }
    #[test]
    fn rejects_invalid() {
        for table in [
            "foo\nx",
            "id,title\nREQ-bad,Sample",
            "id,title\n0,Sample",
            "title,tags\nx,[42]",
            "title,sourceType,SOURCETYPE\nx,PRD,PRD",
            "title,title\nx,y",
            "title,status\n,Approved",
            "title\n",
        ] {
            assert!(import(table.as_bytes(), "csv").is_err())
        }
        assert!(import(b"invalid", "xlsx").is_err());
    }
}
