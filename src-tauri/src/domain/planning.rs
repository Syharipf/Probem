use super::{field, now, Result, State, V};
use chrono::NaiveDate;
use serde::Deserialize;
use serde_json::json;
use std::collections::{BTreeMap, HashSet};

type Row = BTreeMap<String, String>;
const MANAGED: &[&str] = &[
    "id",
    "originalStart",
    "originalDue",
    "acceptedAt",
    "acceptedVersion",
];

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

fn validate(
    fields: &[V],
    row: &Row,
    legacy: &mut BTreeMap<(String, String), usize>,
    unchanged: bool,
) -> Result<()> {
    let get = |k: &str| row.get(k).map_or("", String::as_str);
    for key in row.keys() {
        if !MANAGED.contains(&key.as_str()) && !fields.iter().any(|f| f["key"] == *key) {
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
        if required && value.trim().is_empty() && !(unchanged && key == "blockedReason") {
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
            Some("nonnegative") if value != "0" && !hours(value) => {
                return Err(format!("Invalid {label}"))
            }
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
    fn validate_planning_links(&self, section: &str, rows: &[Row]) -> Result<()> {
        let keys = |kind: &str| -> HashSet<String> {
            match kind {
                "requirementIds" => self.requirements.iter().map(|r| r.id.to_string()).collect(),
                "caseIds" => self.cases.iter().map(|r| r.id.to_string()).collect(),
                "testTypeIds" => self
                    .planning
                    .get("types")
                    .into_iter()
                    .flatten()
                    .filter_map(|r| r.get("id").cloned())
                    .collect(),
                "environmentIds" => self
                    .catalog
                    .get("configuration")
                    .into_iter()
                    .flatten()
                    .filter_map(|r| r.get("id").cloned())
                    .collect(),
                "dependencyIds" => rows.iter().filter_map(|r| r.get("id").cloned()).collect(),
                _ => HashSet::new(),
            }
        };
        for key in [
            "requirementIds",
            "caseIds",
            "testTypeIds",
            "environmentIds",
            "dependencyIds",
        ] {
            if !rows
                .iter()
                .any(|row| row.get(key).is_some_and(|value| !value.is_empty()))
            {
                continue;
            }
            let valid = keys(key);
            for row in rows {
                let mut seen = HashSet::new();
                if let Some(value) = row.get(key).filter(|value| !value.is_empty()) {
                    if value.split(',').any(|id| {
                        !valid.contains(id)
                            || !seen.insert(id)
                            || key == "dependencyIds" && row.get("id").is_some_and(|own| own == id)
                    }) {
                        return Err(format!("Choose valid distinct {key}"));
                    }
                }
            }
        }
        if section == "schedule" {
            for row in rows {
                let root = &row["id"];
                let mut stack: Vec<&str> = row
                    .get("dependencyIds")
                    .filter(|s| !s.is_empty())
                    .map(|s| s.split(',').collect())
                    .unwrap_or_default();
                let mut visited = HashSet::new();
                while let Some(id) = stack.pop() {
                    if id == root {
                        return Err("Circular milestone dependency".into());
                    }
                    if !visited.insert(id) {
                        continue;
                    }
                    if let Some(deps) = rows
                        .iter()
                        .find(|r| r["id"] == id)
                        .and_then(|r| r.get("dependencyIds"))
                        .filter(|s| !s.is_empty())
                    {
                        stack.extend(deps.split(','));
                    }
                }
            }
        }
        if section == "criteria" {
            for objective in &self.scope.objective_measures {
                let matches = |row: &Row| {
                    row.get("phase").is_some_and(|phase| phase == "Exit")
                        && (row.get("id") == Some(&objective.exit_criterion)
                            || row.get("title").is_some_and(|title| {
                                format!("title:{title}") == objective.exit_criterion
                            }))
                };
                if self
                    .planning
                    .get("criteria")
                    .is_some_and(|old| old.iter().any(matches))
                    && !rows.iter().any(matches)
                {
                    return Err(
                        "Unlink the objective from this exit criterion before removing it".into(),
                    );
                }
            }
        }
        if section == "types" {
            let valid: HashSet<_> = rows.iter().filter_map(|r| r.get("id")).collect();
            for row in self.planning.get("quality").into_iter().flatten() {
                if row.get("testTypeIds").is_some_and(|s| {
                    s.split(',')
                        .filter(|id| !id.is_empty())
                        .any(|id| !valid.iter().any(|r| r.as_str() == id))
                }) {
                    return Err("Unlink this test type from Quality Characteristics first".into());
                }
            }
        }
        Ok(())
    }
    pub(super) fn planning_event(&mut self, section: &str, detail: String) {
        self.planning_history.push(json!({
            "at":now(),"section":section,"detail":detail,
            "revision":self.revision,"actor":if self.personal {"Personal"} else {"Team"}
        }));
        if self.planning_history.len() > 200 {
            self.planning_history
                .drain(..self.planning_history.len() - 200);
        }
    }
    pub(super) fn approve_planning(&mut self, data: &V) -> Result<()> {
        if self.scope.objectives.trim().is_empty()
            || self.plan.trim().is_empty()
            || self.build.trim().is_empty()
        {
            return Err("Complete objectives, plan summary and target build first".into());
        }
        let by = field(data, "by")?;
        if by.len() > 256 || by.chars().any(char::is_control) {
            return Err("Invalid approver name".into());
        }
        self.planning_baseline = Some(json!({
            "at":now(),"by":by,"revision":self.revision,"scope":self.scope,
            "plan":self.plan,"build":self.build,"planning":self.planning
        }));
        self.planning_event("baseline", format!("Plan approved by {by}"));
        Ok(())
    }
    pub(super) fn comment_planning(&mut self, data: &V) -> Result<()> {
        let section = field(data, "section")?;
        if section != "scope" && schema()[section].is_null() {
            return Err("Unknown planning section".into());
        }
        self.planning_event(section, format!("Comment · {}", field(data, "text")?));
        Ok(())
    }
    pub(super) fn import_planning_template(&mut self, data: &V) -> Result<()> {
        let template = data["planning"]
            .as_object()
            .ok_or("Expected planning template")?;
        if template.keys().any(|key| schema()[key].is_null()) {
            return Err("Unknown template section".into());
        }
        for section in schema().as_object().unwrap().keys() {
            if self
                .planning
                .get(section)
                .is_some_and(|rows| !rows.is_empty())
            {
                continue;
            }
            if let Some(rows) = template.get(section) {
                let rows: Vec<Row> =
                    serde_json::from_value(rows.clone()).map_err(|_| "Invalid template rows")?;
                let clean: Vec<Row> = rows
                    .into_iter()
                    .map(|mut row| {
                        row.retain(|k, _| {
                            !MANAGED.contains(&k.as_str())
                                && !matches!(
                                    k.as_str(),
                                    "risk"
                                        | "dependencyIds"
                                        | "caseIds"
                                        | "requirementIds"
                                        | "testTypeIds"
                                        | "environmentIds"
                                        | "techniqueRequirement"
                                        | "techniqueDesign"
                                        | "evidence"
                                        | "shiftReason"
                                        | "revisionNotes"
                                        | "waiverReason"
                                        | "waiverBy"
                                        | "waiverUntil"
                                        | "actualHours"
                                )
                        });
                        if let Some(status) = row.get_mut("status") {
                            *status = if section == "criteria" {
                                "Pending"
                            } else {
                                "Planned"
                            }
                            .into();
                        }
                        row
                    })
                    .collect();
                self.save_planning(&json!({"section":section,"rows":clean}))?;
            }
        }
        if self.scope.objectives.trim().is_empty() {
            if let Some(scope) = data["scope"].as_object() {
                for (key, field) in [
                    ("objectives", &mut self.scope.objectives),
                    ("included", &mut self.scope.included),
                    ("excluded", &mut self.scope.excluded),
                    ("assumptions", &mut self.scope.assumptions),
                ] {
                    if let Some(value) = scope.get(key) {
                        let value = value
                            .as_str()
                            .filter(|text| text.len() <= 4096)
                            .ok_or("Scope template text must be at most 4096 bytes")?;
                        if field.trim().is_empty() {
                            *field = value.to_owned();
                        }
                    }
                }
            }
        }
        self.planning_event("scope", "Imported plan template into empty sections".into());
        Ok(())
    }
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
        let old_rows = self.planning.get(section).cloned().unwrap_or_default();
        let mut matched = HashSet::new();
        let mut ids = HashSet::new();
        let mut events = Vec::new();
        for (index, value) in input.iter().enumerate() {
            let mut row = Row::deserialize(value).map_err(|_| "Expected text fields")?;
            let old_index = old_rows
                .iter()
                .enumerate()
                .find(|(i, old)| {
                    !matched.contains(i)
                        && row.get("id").is_some_and(|id| old.get("id") == Some(id))
                })
                .or_else(|| {
                    old_rows.iter().enumerate().find(|(i, old)| {
                        !matched.contains(i)
                            && old.get("id").is_none()
                            && old.get("title") == row.get("title")
                    })
                })
                .map(|(i, _)| i);
            if let Some(i) = old_index {
                matched.insert(i);
            }
            let old = old_index.map(|i| &old_rows[i]);
            let unchanged = old.is_some_and(|item| item == &row);
            validate(fields, &row, &mut legacy, unchanged)
                .map_err(|e| format!("Row {}: {e}", index + 1))?;
            if section == "criteria" {
                super::release::validate_criterion(&row, old)?;
            }
            if section == "quality"
                && row
                    .get("metric")
                    .is_some_and(|value| !value.is_empty() && value != "Manual")
            {
                let maximum = if row["metric"].ends_with("(%)") {
                    100.
                } else {
                    100000.
                };
                if !row
                    .get("threshold")
                    .is_some_and(|n| n.parse::<f64>().is_ok_and(|v| v >= 0. && v <= maximum))
                {
                    return Err("Enter a valid quality threshold".into());
                }
            }
            for key in ["caseCount", "targetCount"] {
                if row
                    .get(key)
                    .is_some_and(|s| !s.is_empty() && s.parse::<usize>().is_err())
                {
                    return Err("Case counts must be whole numbers".into());
                }
            }
            if section == "techniques"
                && row.get("techniqueRequirement").is_some_and(|id| {
                    !id.is_empty()
                        && old.and_then(|row| row.get("techniqueRequirement")) != Some(id)
                        && !self
                            .requirements
                            .iter()
                            .any(|r| r.id.to_string() == *id && !r.archived)
                })
            {
                return Err("Choose an active requirement for the technique".into());
            }
            let id = row
                .get("id")
                .filter(|id| !id.is_empty())
                .cloned()
                .or_else(|| old.and_then(|r| r.get("id").cloned()))
                .unwrap_or_else(|| uuid::Uuid::new_v4().to_string());
            if uuid::Uuid::parse_str(&id).is_err() || !ids.insert(id.clone()) {
                return Err("Expected unique planning row IDs".into());
            }
            for key in MANAGED.iter().filter(|&&key| key != "id") {
                row.remove(*key);
                if let Some(value) = old.and_then(|r| r.get(*key)) {
                    row.insert((*key).into(), value.clone());
                }
            }
            row.insert("id".into(), id.clone());
            if section == "schedule" {
                let get = |r: &Row, k: &str| r.get(k).cloned().unwrap_or_default();
                let start = get(&row, "start");
                let due = get(&row, "due");
                if let Some(old) = old {
                    let prior_start = get(old, "start");
                    let prior_due = get(old, "due");
                    if start != prior_start || due != prior_due {
                        let reason = field(&json!(row), "shiftReason")?.to_owned();
                        events.push(format!(
                            "{} · dates {prior_start} – {prior_due} → {start} – {due} · {reason}",
                            row["title"]
                        ));
                    }
                    row.entry("originalStart".into()).or_insert(prior_start);
                    row.entry("originalDue".into()).or_insert(prior_due);
                } else {
                    row.insert("originalStart".into(), start);
                    row.insert("originalDue".into(), due);
                }
            }
            if section == "deliverables"
                && row.get("status").is_some_and(|s| s == "Accepted")
                && old.is_none_or(|o| {
                    o.get("status") != row.get("status")
                        || o.get("documentVersion") != row.get("documentVersion")
                        || o.get("evidence") != row.get("evidence")
                })
            {
                row.insert("acceptedAt".into(), now());
                row.insert("acceptedVersion".into(), "pending".into());
                events.push(format!(
                    "{} · accepted version {} · {}",
                    row["title"],
                    row.get("documentVersion")
                        .map_or("unspecified", String::as_str),
                    row.get("evidence").map_or("", String::as_str)
                ));
            }
            if old.is_none_or(|o| o != &row) {
                events.push(format!(
                    "{} · {}{}",
                    row["title"],
                    if old.is_some() { "Updated" } else { "Added" },
                    row.get("status")
                        .filter(|s| !s.is_empty())
                        .map(|s| format!(" · {s}"))
                        .unwrap_or_default()
                ));
                if section == "deliverables" && row.get("status").is_some_and(|s| s == "Rejected") {
                    events.push(format!(
                        "{} · Rejection · {}",
                        row["title"], row["revisionNotes"]
                    ));
                }
            }
            rows.push(row);
        }
        for (i, old) in old_rows
            .iter()
            .enumerate()
            .filter(|(i, _)| !matched.contains(i))
        {
            let _ = i;
            events.push(format!(
                "{} · Removed",
                old.get("title").map_or("Untitled", String::as_str)
            ));
        }
        self.validate_planning_links(section, &rows)?;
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
        for event in events {
            self.planning_event(section, event);
        }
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
