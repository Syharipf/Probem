//! Bounded, in-process readers. Never include reporter logs or response bodies in evidence.
mod external;
use roxmltree::{Document, Node, ParsingOptions};
use serde_json::Value;
use std::collections::{BTreeMap, HashSet};

use crate::domain::ImportedAttempt as Item;
const INVALID: &str = "Invalid or incomplete report for this format.";
const LIMIT: &str = "Report exceeds import limits.";
const DUPLICATE: &str = "Ambiguous test identity.";

pub fn parse(format: &str, raw: &str) -> Result<Vec<Item>, String> {
    if raw.len() > 4 * 1024 * 1024 {
        return Err(LIMIT.into());
    }
    let raw = raw.strip_prefix('\u{feff}').unwrap_or(raw);
    let items = match format {
        "pw" => playwright(raw)?,
        "csv" => csv_samples(raw)?,
        "newman" | "k6" | "axe" | "lighthouse" | "zap" => external::parse(format, raw)?,
        "cypress" | "selenium" | "junit" | "jtl" => {
            if raw.contains("<!DOCTYPE") {
                return Err(INVALID.into());
            }
            let doc = Document::parse_with_options(
                raw,
                ParsingOptions {
                    allow_dtd: false,
                    nodes_limit: 100_000,
                },
            )
            .map_err(|_| INVALID)?;
            let root = doc.root_element();
            if format == "jtl" {
                xml_samples(root)?
            } else {
                junit(root, format)?
            }
        }
        _ => return Err("Unsupported adapter.".into()),
    };
    if items.is_empty() {
        return Err("No results found.".into());
    }
    Ok(items)
}

fn validate(value: &str) -> Result<&str, String> {
    if value.is_empty()
        || value.trim() != value
        || value.len() > 512
        || value.chars().any(char::is_control)
    {
        return Err("Invalid test identity or sample label.".into());
    }
    Ok(value)
}

fn segment(value: &str) -> Result<String, String> {
    Ok(validate(value)?.replace('%', "%25").replace('/', "%2F"))
}

fn array<'a>(v: &'a Value, field: &str) -> Result<&'a [Value], String> {
    match v.get(field) {
        Some(Value::Array(a)) => Ok(a),
        None if field == "suites" => Ok(&[]),
        _ => Err(INVALID.into()),
    }
}
fn title(v: &Value) -> Result<String, String> {
    segment(v["title"].as_str().ok_or(INVALID)?)
}

fn explicit_playwright_key(spec: &Value) -> Result<Option<String>, String> {
    use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine};
    let name = spec["title"].as_str().ok_or(INVALID)?;
    let Some((label, marker)) = name.rsplit_once(" [probem-key=") else {
        return Ok(None);
    };
    if label.trim().is_empty() {
        return Err(INVALID.into());
    }
    let marker = marker.strip_suffix(']').filter(|v| !v.is_empty() && v.len() <= 683)
        .ok_or("Invalid Probem mapping marker in Playwright test title.")?;
    let key = URL_SAFE_NO_PAD.decode(marker).ok()
        .and_then(|bytes| String::from_utf8(bytes).ok())
        .filter(|key| !key.is_empty() && key.len() <= 512 && key.trim() == key && !key.chars().any(char::is_control))
        .ok_or("Invalid Probem mapping marker in Playwright test title.")?;
    Ok(Some(key))
}

fn playwright(raw: &str) -> Result<Vec<Item>, String> {
    let report: Value = serde_json::from_str(raw).map_err(|_| INVALID)?;
    if report
        .get("errors")
        .is_some_and(|e| e.as_array().is_none_or(|a| !a.is_empty()))
    {
        return Err("Playwright reported global errors.".into());
    }
    let mut pending = vec![(&report, String::new())];
    let mut keys = HashSet::new();
    let mut items = Vec::new();
    while let Some((parent, path)) = pending.pop() {
        for suite in array(parent, "suites")?.iter().rev() {
            let suite_path = format!("{path}/{}", title(suite)?);
            if suite_path.len() > 512 || pending.len() >= 10000 {
                return Err(LIMIT.into());
            }
            pending.push((suite, suite_path));
        }
        if path.is_empty() {
            continue;
        }
        for spec in array(parent, "specs")? {
            let mapped = explicit_playwright_key(spec)?;
            let tests = array(spec, "tests")?;
            if tests.is_empty() {
                return Err(INVALID.into());
            }
            for test in tests {
                let project = test["projectName"]
                    .as_str()
                    .filter(|s| !s.is_empty())
                    .or_else(|| test["projectId"].as_str().filter(|s| !s.is_empty()))
                    .unwrap_or("default");
                let key = match &mapped {
                    Some(key) => key.clone(),
                    None => format!("{}{path}/{}", segment(project)?, title(spec)?),
                };
                let results = array(test, "results")?;
                if results.is_empty() || key.len() > 512 {
                    return Err(INVALID.into());
                }
                if !keys.insert(key.clone()) {
                    return Err(DUPLICATE.into());
                }
                for (retry, result) in results.iter().enumerate() {
                    if result["retry"].as_u64() != Some(retry as u64) {
                        return Err("Missing or conflicting retry ordinal.".into());
                    }
                    let source = result["status"].as_str().ok_or(INVALID)?;
                    let status = match source {
                        "passed" => "pass",
                        "failed" | "timedOut" => "fail",
                        "skipped" => "skipped",
                        "interrupted" => "unknown",
                        _ => return Err(INVALID.into()),
                    };
                    if items.len() >= 10000 {
                        return Err(LIMIT.into());
                    }
                    items.push(Item {
                        key: key.clone(),
                        status: status.into(),
                        evidence: format!("Playwright JSON · attempt {} · {source}", retry + 1),
                        samples: vec![],
                        k6: None,
                        duration_ms: result["duration"].as_u64(),
                    });
                }
            }
        }
    }
    Ok(items)
}

fn junit(root: Node, format: &str) -> Result<Vec<Item>, String> {
    if !root.has_tag_name("testsuites") && !root.has_tag_name("testsuite") {
        return Err(INVALID.into());
    }
    let engine = match format {
        "cypress" => "Cypress",
        "selenium" => "Selenium",
        _ => "Playwright",
    };
    let mut items = vec![];
    let mut seen = HashSet::new();
    for case in root.descendants().filter(|n| n.has_tag_name("testcase")) {
        let suite = case
            .parent()
            .filter(|n| n.has_tag_name("testsuite"))
            .ok_or(INVALID)?;
        let key = format!(
            "{}/{}/{}",
            segment(suite.attribute("name").ok_or(INVALID)?)?,
            segment(case.attribute("classname").ok_or(INVALID)?)?,
            segment(case.attribute("name").ok_or(INVALID)?)?
        );
        if items.len() >= 10000 || key.len() > 512 {
            return Err(LIMIT.into());
        }
        if !seen.insert(key.clone()) {
            return Err(DUPLICATE.into());
        }
        let mut status = None;
        for child in case.children().filter(Node::is_element) {
            let value = match child.tag_name().name() {
                "system-out" | "system-err" | "properties" => continue,
                "error" | "failure" => "fail",
                "skipped" => "skipped",
                _ => return Err(INVALID.into()),
            };
            if status.replace(value).is_some_and(|s| s != value) {
                return Err(INVALID.into());
            }
        }
        items.push(Item {
            key,
            status: status.unwrap_or("pass").into(),
            evidence: format!("{engine} JUnit · historyComplete=false · retryCount=null"),
            samples: vec![],
            k6: None,
            duration_ms: None,
        });
    }
    if root
        .attribute("tests")
        .is_some_and(|n| n.parse::<usize>().ok() != Some(items.len()))
    {
        return Err(INVALID.into());
    }
    Ok(items)
}

#[derive(Default)]
struct Cohort {
    samples: Vec<u64>,
    failed: usize,
    first: u64,
    last: u64,
}

#[derive(Default)]
struct Batch {
    groups: BTreeMap<String, Cohort>,
    count: usize,
}

impl Batch {
    fn push(
        &mut self,
        label: &str,
        timestamp: &str,
        elapsed: &str,
        success: &str,
    ) -> Result<(), String> {
        self.count += 1;
        if self.count > 50000 {
            return Err(LIMIT.into());
        }
        let label = validate(label)?;
        let time = timestamp.parse::<u64>().map_err(|_| INVALID)?;
        let latency = elapsed.parse::<u64>().map_err(|_| INVALID)?;
        if time > 253402300799999 || latency > u32::MAX as u64 {
            return Err(INVALID.into());
        }
        let ok = success.parse::<bool>().map_err(|_| INVALID)?;
        let group = self.groups.entry(label.to_owned()).or_default();
        if group.samples.is_empty() {
            group.first = time;
        }
        group.first = group.first.min(time);
        group.last = group.last.max(time);
        group.samples.push(latency);
        if !ok {
            group.failed += 1;
        }
        Ok(())
    }
    fn finish(self, complete: bool) -> Vec<Item> {
        self.groups.into_iter().map(|(key,g)|{
            let n=g.samples.len();
            let mut sorted=g.samples.clone();
            sorted.sort_unstable();
            let p95=(n>=5).then(||sorted[(n*95).div_ceil(100)-1]);
            let status=if g.failed>0 || p95.is_some_and(|v|v>300){"fail"}else if !complete||p95.is_none(){"unknown"}else{"pass"};
            let latency=p95.map_or_else(||"unknown (<5)".into(),|v|format!("{v} ms"));
            Item{k6:None,duration_ms:None,key,status:status.into(),samples:g.samples,evidence:format!("JMeter · n={n} · failed={} · p95={latency} · complete={complete} · UTC ms [{},{})",g.failed,g.first,g.last+1)}
        }).collect()
    }
}

fn xml_samples(root: Node) -> Result<Vec<Item>, String> {
    if !root.has_tag_name("testResults") {
        return Err(INVALID.into());
    }
    let mut batch = Batch::default();
    let mut complete = false;
    for n in root.children() {
        if n.is_text() && n.text().unwrap_or("").trim().is_empty() {
            continue;
        }
        if complete {
            return Err(INVALID.into());
        }
        if n.is_comment() {
            complete = n.text().is_some_and(|s| s.trim() == "end");
            continue;
        }
        if !n.has_tag_name("httpSample") && !n.has_tag_name("sample") {
            return Err(INVALID.into());
        }
        let get = |key: &str| n.attribute(key).ok_or(INVALID);
        batch.push(get("lb")?, get("ts")?, get("t")?, get("s")?)?;
    }
    Ok(batch.finish(complete))
}

// This JTL profile accepts one physical line per sample. csv::Reader alone
// tolerates broken quoting, which could hide later records in a single field.
fn csv_samples(raw: &str) -> Result<Vec<Item>, String> {
    let raw = raw.trim_end_matches(['\n', '\r']);
    let (data, complete) = match raw.strip_suffix("\n# end") {
        Some(s) => (s, true),
        None => (raw, false),
    };
    for line in data.lines() {
        if line.is_empty() || line.contains('\r') {
            return Err(INVALID.into());
        }
        let mut start = true;
        let mut quoted = false;
        let mut chars = line.chars().peekable();
        while let Some(c) = chars.next() {
            if c == '"' {
                if quoted && chars.peek() == Some(&'"') {
                    chars.next();
                    continue;
                }
                if (!quoted && !start) || (quoted && chars.peek().is_some_and(|c| *c != ',')) {
                    return Err(INVALID.into());
                }
                quoted = !quoted;
            }
            start = c == ',';
        }
        if quoted {
            return Err(INVALID.into());
        }
    }
    let mut reader = csv::Reader::from_reader(data.as_bytes());
    let headers = reader.headers().map_err(|_| INVALID)?;
    if headers.len() > 256 || headers.iter().collect::<HashSet<_>>().len() != headers.len() {
        return Err(INVALID.into());
    }
    let field = |name: &str| {
        headers
            .iter()
            .position(|h| h == name)
            .ok_or("Required JTL columns: timeStamp,elapsed,label,success")
    };
    let (label, time, duration, ok) = (
        field("label")?,
        field("timeStamp")?,
        field("elapsed")?,
        field("success")?,
    );
    let mut batch = Batch::default();
    for row in reader.records() {
        let row = row.map_err(|_| INVALID)?;
        batch.push(&row[label], &row[time], &row[duration], &row[ok])?;
    }
    Ok(batch.finish(complete))
}

#[cfg(test)]
mod tests {
    use super::*;
    const JSON: &str = include_str!("../../docs/fixtures/playwright.json");
    const XML: &str = include_str!("../../docs/fixtures/junit.xml");
    const CSV: &str = include_str!("../../docs/fixtures/catalog.csv");
    const JTL: &str = include_str!("../../docs/fixtures/catalog.jtl");
    #[test]
    fn playwright_retry_and_history() {
        let results = parse("pw", JSON).unwrap();
        assert_eq!(results.len(), 2);
        assert_eq!(results[0].key, "chromium/cart.spec.ts/Checkout");
        assert_eq!(results[0].key, results[1].key);
        assert_eq!(results[0].status, "fail");
        assert_eq!(results[1].status, "pass");
        assert!(parse("pw", &JSON.replace("\"retry\": 1", "\"retry\": 2")).is_err());
        let junit = parse("junit", XML).unwrap();
        assert_eq!(junit[0].key, "cart/cart.spec.ts/Checkout");
        assert_eq!(junit[0].status, "pass");
        assert!(junit[0].evidence.contains("historyComplete=false"));
        assert!(parse(
            "junit",
            &XML.replace(
                "</testsuite>",
                "<testcase classname=\"cart.spec.ts\" name=\"Checkout\"/></testsuite>"
            )
        )
        .is_err());
    }

    #[test]
    fn latency_gate() {
        for (format, raw, marker) in [("csv", CSV, "# end"), ("jtl", JTL, "<!-- end -->")] {
            let items = parse(format, raw).unwrap();
            assert_eq!(items.len(), 1);
            assert_eq!(items[0].key, "Catalog");
            assert_eq!(items[0].samples, [100, 120, 150, 220, 400]);
            assert_eq!(items[0].status, "fail");
            assert!(items[0].evidence.contains("p95=400 ms"));
            let fast = raw.replace("400", "250");
            assert_eq!(parse(format, &fast).unwrap()[0].status, "pass");
            assert_eq!(
                parse(format, &fast.replace(marker, "")).unwrap()[0].status,
                "unknown"
            );
        }
        assert_eq!(
            parse(
                "csv",
                "label,elapsed,timeStamp,success\n\"X,Y\",10,0,true\n# end"
            )
            .unwrap()[0]
                .status,
            "unknown"
        );
    }

    #[test]
    fn reject_broken_reports() {
        assert!(parse("junit", &format!("<!DOCTYPE testsuites>{XML}")).is_err());
        assert!(parse("jtl", &JTL.replace("ts=", "x=")).is_err());
        assert!(parse("csv", &CSV.replace("Catalog", "\"Catalog")).is_err());
        assert!(parse("csv", &CSV.replace("true", "")).is_err());
        assert!(parse("pw", "[]").is_err());
    }
}
