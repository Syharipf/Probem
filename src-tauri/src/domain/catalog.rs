use super::{field, Result, State, V};
use serde::Deserialize;
use std::collections::{BTreeMap, HashSet};
use std::sync::LazyLock;
use uuid::Uuid;

pub(crate) fn schemas() -> &'static V {
    static CATALOG: LazyLock<V> = LazyLock::new(|| {
        serde_json::from_str(include_str!("../../../src/features/repository/schema.json"))
            .expect("invalid bundled repository schema")
    });
    &CATALOG
}

type Row = BTreeMap<String, String>;
const ENVIRONMENT_LINKS: [&str; 5] = ["variables", "endpoints", "dependencies", "devices", "tools"];

pub(crate) fn development(op: &str, data: &V) -> bool {
    op == "catalog"
        && matches!(
            data["section"].as_str().map(str::trim),
            Some("scenarios" | "caseDetails" | "suites" | "datasets" | "scripts")
        )
}

impl State {
    pub(super) fn save_catalog(&mut self, data: &V) -> Result<()> {
        let section = field(data, "section")?;
        let linked = ENVIRONMENT_LINKS.contains(&section);
        if !development("catalog", data)
            && !linked
            && !matches!(section, "configuration" | "lessons")
        {
            return Err("Unknown catalog section".into());
        }
        if development("catalog", data) && self.approved && !self.personal {
            return Err("Approved baseline is immutable. Start a revision.".into());
        }
        let input = data["rows"]
            .as_array()
            .filter(|rows| rows.len() <= 200)
            .ok_or("Expected up to 200 catalog rows")?;
        let cases: HashSet<_> = self.cases.iter().map(|case| case.id.to_string()).collect();
        let configs: HashSet<_> = self
            .catalog
            .get("configuration")
            .into_iter()
            .flatten()
            .filter_map(|row| row.get("id"))
            .collect();
        let schema = schemas()
            .as_object()
            .and_then(|pages| pages.values().find(|page| page["section"] == section))
            .ok_or("Unknown catalog section")?;
        let mut ids = HashSet::new();
        let mut rows = Vec::new();
        for value in input {
            let row = Row::deserialize(value).map_err(|_| "Expected text fields")?;
            for (key, val) in &row {
                let allowed = match key.as_str() {
                    "id" | "title" | "notes" | "owner" | "status" | "reference" | "value" => true,
                    "environment" => linked,
                    "cases" => matches!(section, "scenarios" | "scripts" | "suites"),
                    "req" => section == "scenarios",
                    _ => false,
                };
                if !allowed || val.len() > 4096 {
                    return Err("Invalid catalog field or length".into());
                }
            }
            field(value, "title")?;
            field(value, "notes")?;
            if matches!(section, "variables" | "endpoints") {
                field(value, "value")?;
            }
            let id = field(value, "id")?;
            let valid = if section == "caseDetails" {
                cases.contains(id)
            } else {
                Uuid::parse_str(id).is_ok_and(|uuid| !uuid.is_nil() && uuid.to_string() == id)
            };
            if !valid || value["id"] != id || !ids.insert(id) {
                return Err("Expected a valid unique record ID".into());
            }
            if let Some(status) = row.get("status").filter(|v| !v.is_empty()) {
                let allowed = schema["statuses"]
                    .as_array()
                    .is_some_and(|options| options.iter().any(|option| option == status.as_str()));
                // Keep an existing custom value only on the same record.
                if !allowed
                    && !self
                        .catalog
                        .get(section)
                        .into_iter()
                        .flatten()
                        .any(|r| r.get("id") == row.get("id") && r.get("status") == Some(status))
                {
                    return Err(format!(
                        "Invalid status for {section}. Choose a listed option."
                    ));
                }
            }
            if let Some(req) = row.get("req").filter(|v| !v.is_empty()) {
                let existing = self
                    .catalog
                    .get(section)
                    .into_iter()
                    .flatten()
                    .any(|r| r.get("id") == row.get("id") && r.get("req") == Some(req));
                if !self
                    .requirements
                    .iter()
                    .any(|r| r.id.to_string() == *req && (!r.archived || existing))
                {
                    return Err("Select an active requirement".into());
                }
            }
            if let Some(env) = row.get("environment").filter(|v| !v.is_empty()) {
                if !configs.contains(env) {
                    return Err("Select an existing environment".into());
                }
            }
            let list = row.get("cases").map_or("", String::as_str);
            if section == "suites" || !list.is_empty() {
                let mut seen = HashSet::new();
                for case in list.split(',').map(str::trim) {
                    if !cases.contains(case) || !seen.insert(case) {
                        return Err("Select unique existing test cases".into());
                    }
                }
            }
            rows.push(row);
        }
        if section == "configuration"
            && ENVIRONMENT_LINKS
                .iter()
                .filter_map(|k| self.catalog.get(*k))
                .flatten()
                .filter_map(|r| r.get("environment"))
                .any(|env| !env.is_empty() && !ids.contains(env.as_str()))
        {
            return Err("Unlink environment records before deleting their configuration".into());
        }
        self.catalog.insert(section.into(), rows);
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn catalog_dropdown_limits_apply_to_new_and_changed_values() {
        let mut state = State::default();
        let id = Uuid::new_v4().to_string();
        let mut data = json!({"section":"configuration","rows":[
            {"id":id,"title":"QA","notes":"Reset","status":"Local"}
        ]});
        state.save_catalog(&data).unwrap();
        data["rows"][0]["status"] = json!("Sandbox");
        assert!(state.save_catalog(&data).is_err());
        assert_eq!(state.catalog["configuration"][0]["status"], "Local");

        state.catalog.get_mut("configuration").unwrap()[0]
            .insert("status".into(), "Sandbox".into());
        data["rows"][0]["notes"] = json!("Updated");
        state.save_catalog(&data).unwrap();
        data["rows"][0]["id"] = json!(Uuid::new_v4().to_string());
        assert!(state.save_catalog(&data).is_err());
        data["rows"][0]["status"] = json!("Staging");
        state.save_catalog(&data).unwrap();
    }
}
