use super::{field, Result, State, V};
use chrono::NaiveDate;
use serde::Deserialize;
use std::collections::{BTreeMap, HashSet};

type Row = BTreeMap<String, String>;

fn hours(s: &str) -> bool {
    let (whole, fraction) = s.split_once('.').unwrap_or((s, "0"));
    !whole.is_empty()
        && !fraction.is_empty()
        && whole
            .bytes()
            .chain(fraction.bytes())
            .all(|b| b.is_ascii_digit())
        && s.parse::<f64>().is_ok_and(|v| v > 0. && v <= 100000.)
}

fn date(s: &str) -> bool {
    NaiveDate::parse_from_str(s, "%Y-%m-%d")
        .is_ok_and(|d| d.to_string() == s && !s.starts_with("0000") && s.len() == 10)
}

pub(crate) fn schema() -> &'static V {
    static SCHEMA: std::sync::OnceLock<V> = std::sync::OnceLock::new();
    SCHEMA.get_or_init(|| {
        serde_json::from_str(include_str!("../../../src/features/planning/schema.json"))
            .expect("valid planning schema")
    })
}

fn validate(fields: &[V], row: &Row, legacy: &mut BTreeMap<(String, String), usize>) -> Result<()> {
    let get = |k: &str| row.get(k).map_or("", String::as_str);
    for key in row.keys() {
        if !fields.iter().any(|f| f["key"] == *key) {
            return Err(format!("Unknown planning field {key}"));
        }
    }
    for f in fields {
        let key = f["key"].as_str().unwrap();
        let label = f["label"].as_str().unwrap();
        let value = get(key);
        let required = f["optional"] != true
            || f.get("requiredWhen").is_some_and(|rule| {
                let trigger = get(rule["key"].as_str().unwrap());
                rule["values"]
                    .as_array()
                    .unwrap()
                    .iter()
                    .any(|v| v == trigger)
            });
        if required && value.trim().is_empty() {
            return Err(format!("{label} is required"));
        }
        if value.is_empty() {
            continue;
        }
        if value.len() > f["maxBytes"].as_u64().unwrap_or(4096) as usize {
            return Err(format!("{label} is too long"));
        }
        if let Some(options) = f["options"].as_array() {
            // Empty options are populated from registered risks below.
            if !options.is_empty() && !options.iter().any(|v| v == value) {
                let count = legacy
                    .get_mut(&(key.to_owned(), value.to_owned()))
                    .filter(|v| **v > 0)
                    .ok_or_else(|| format!("Select a valid {label}"))?;
                *count -= 1;
            }
        }
        match f["kind"].as_str() {
            Some("hours") if !hours(value) => return Err(format!("Invalid {label}")),
            Some("date") if !date(value) => return Err(format!("Invalid {label}")),
            _ => {}
        }
    }
    if get("start") > get("due") {
        return Err("Due date cannot precede the start date".into());
    }
    Ok(())
}

impl State {
    pub(super) fn save_planning(&mut self, data: &V) -> Result<()> {
        let section = field(data, "section")?;
        let fields = schema()[section]["fields"]
            .as_array()
            .ok_or("Unknown planning section")?;
        // Earlier versions accepted free text in these dropdowns. Match values
        // by count rather than index so reordering never duplicates an exception.
        let mut legacy = BTreeMap::new();
        if matches!(section, "types" | "techniques") {
            for row in self.planning.get(section).into_iter().flatten() {
                for key in ["title", "level"] {
                    if let Some(value) = row.get(key) {
                        *legacy.entry((key.to_owned(), value.clone())).or_default() += 1;
                    }
                }
            }
        }
        let input = data["rows"]
            .as_array()
            .filter(|rows| rows.len() <= 200)
            .ok_or("Expected up to 200 planning rows")?;
        let mut rows = Vec::new();
        for (index, value) in input.iter().enumerate() {
            let row = Row::deserialize(value).map_err(|_| "Expected text fields")?;
            validate(fields, &row, &mut legacy).map_err(|e| format!("Row {}: {e}", index + 1))?;
            rows.push(row);
        }
        match section {
            "quality" => {
                if let Some(old) = self.planning.get(section) {
                    for row in old {
                        if let Some(name) = row.get("title") {
                            self.quality.remove(name);
                        }
                    }
                }
                let mut seen = HashSet::new();
                for row in &rows {
                    if !seen.insert(&row["title"]) {
                        return Err("Duplicate quality characteristic".into());
                    }
                    let reason = if row["decision"] == "Exclude" {
                        row["notes"].clone()
                    } else {
                        String::new()
                    };
                    self.quality.insert(row["title"].clone(), reason);
                }
            }
            "mitigation" => {
                let mut remaining = BTreeMap::new();
                for key in self
                    .planning
                    .get(section)
                    .into_iter()
                    .flatten()
                    .filter_map(|r| r.get("risk"))
                {
                    *remaining.entry(key).or_insert(0usize) += 1;
                }
                for key in rows
                    .iter()
                    .filter_map(|r| r.get("risk"))
                    .filter(|k| !k.is_empty())
                {
                    if let Some(count) = remaining.get_mut(key).filter(|count| **count > 0) {
                        *count -= 1;
                        continue;
                    }
                    if !self.requirements.iter().any(|req| {
                        !req.archived
                            && req
                                .details
                                .risks
                                .iter()
                                .any(|risk| format!("{}:{}", req.id, risk.id) == *key)
                    }) {
                        return Err("Select an active risk".into());
                    }
                }
            }
            _ => {}
        }
        self.planning.insert(section.into(), rows);
        Ok(())
    }
}

#[test]
fn planning_dropdowns_preserve_only_existing_legacy_values() {
    use serde_json::json;
    let mut state = State::default();
    let current = json!({"title":"Functional","level":"System","notes":"Core flow"});
    let legacy = json!({"title":"Local","level":"Custom","notes":"Original"});
    let save = |s: &mut State, rows: V| s.save_planning(&json!({"section":"types","rows":rows}));
    assert!(save(&mut state, json!([legacy])).is_err());
    state.planning.insert(
        "types".into(),
        serde_json::from_value(json!([legacy, current])).unwrap(),
    );
    let mut edited = legacy.clone();
    edited["notes"] = json!("Revised");
    save(&mut state, json!([current, edited])).unwrap();
    assert!(save(&mut state, json!([current, edited, legacy])).is_err());
    save(&mut state, json!([current])).unwrap();
    assert!(save(&mut state, json!([legacy])).is_err());
    assert!(state.save_planning(&json!({"section":"techniques","rows":[{"title":"Other","basis":"R1","coverage":"100%","notes":"Check"}]})).is_err());
}
