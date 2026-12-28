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
            Some("scenarios" | "caseDetails" | "suites" | "datasets" | "scripts" | "sharedSteps")
        )
}

fn env_name(name: &str) -> bool {
    if name.is_empty() || name.len() > 128 {
        return false;
    }
    name.bytes().enumerate().all(|(index, byte)| {
        byte == b'_' || byte.is_ascii_alphabetic() || index > 0 && byte.is_ascii_digit()
    })
}

fn secret_assignment(text: &str) -> bool {
    text.lines().any(|line| {
        let Some((label, value)) = line.trim().trim_start_matches(['-', '*', ' ']).split_once([':', '=']) else {
            return false;
        };
        let label: String = label
            .chars()
            .filter(|ch| ch.is_ascii_alphabetic())
            .map(|ch| ch.to_ascii_lowercase())
            .collect();
        let value = value.trim().trim_matches(['"', '\'']);
        if !matches!(label.as_str(), "password" | "passwd" | "pwd" | "secret" | "token" | "apikey" | "clientsecret") || value.is_empty() {
            return false;
        }
        !(value.strip_prefix("${").and_then(|value| value.strip_suffix('}')).is_some_and(env_name)
            || value.strip_prefix('$').is_some_and(env_name)
            || value.strip_prefix("env.").is_some_and(env_name)
            || value.strip_prefix("process.env.").is_some_and(env_name)
            || value.eq_ignore_ascii_case("[redacted]")
            || value.eq_ignore_ascii_case("<redacted>"))
    })
}

impl State {
    pub(super) fn save_catalog(&mut self, data: &V) -> Result<()> {
        let section = field(data, "section")?;
        let linked = ENVIRONMENT_LINKS.contains(&section) || section == "datasets";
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
        let previous = self.catalog.get(section);
        for value in input {
            let row = Row::deserialize(value).map_err(|_| "Expected text fields")?;
            let before = previous.into_iter().flatten().find(|item| item.get("id") == row.get("id"));
            for (key, val) in &row {
                let allowed = match key.as_str() {
                    "id" | "title" | "notes" | "owner" | "status" | "reference" | "value" => true,
                    "environment" => linked,
                    "cases" => matches!(section, "scenarios" | "scripts" | "suites" | "datasets" | "dependencies"),
                    "req" => section == "scenarios",
                    "flow" | "criterion" => section == "scenarios",
                    "filterTags" | "changedOnly" | "orderBy" => section == "suites",
                    "secretEnv" => section == "datasets",
                    "versionEndpoint" => section == "configuration",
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
            if section == "variables" && before != Some(&row) {
                let title = field(value, "title")?;
                let setting = field(value, "value")?;
                if !env_name(title) {
                    return Err("Choose a valid environment variable name.".into());
                }
                let sensitive_name = ["password","passwd","token","secret","api_key","apikey","private_key"];
                let sensitive = sensitive_name.iter().any(|name|title.to_ascii_lowercase().contains(name));
                let reference = setting.strip_prefix("${").and_then(|s|s.strip_suffix('}'))
                    .or_else(||setting.strip_prefix("env.")).or_else(||setting.strip_prefix("process.env."))
                    .or_else(||setting.strip_prefix('$')).is_some_and(env_name);
                let exposed = ["bearer ","ghp_","github_pat_","sk-","xoxb-","-----begin","eyj"]
                    .iter().any(|prefix|setting.to_ascii_lowercase().starts_with(prefix));
                if sensitive && !reference || exposed || secret_assignment(&row["notes"]) {
                    return Err("Store a variable reference such as env.PROBEM_TEST_TOKEN. Leave its value on your machine.".into());
                }
            }
            let id = field(value, "id")?;
            if section == "configuration" {
                if let Some(endpoint) = row.get("versionEndpoint").filter(|s|!s.is_empty()) {
                    if !self.catalog.get("endpoints").into_iter().flatten().any(|entry|
                        entry.get("id") == Some(endpoint) && entry.get("environment").is_some_and(|owner|owner==id)) {
                        return Err("Choose a version endpoint linked to this environment.".into());
                    }
                }
            }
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
            if section == "scenarios" {
                if row.get("flow").is_some_and(|flow| !matches!(flow.as_str(), "" | "Positive" | "Negative" | "Alternative")) {
                    return Err("Choose a valid scenario flow type".into());
                }
                if let Some(criterion) = row.get("criterion").filter(|criterion| !criterion.is_empty()) {
                    let req = row.get("req").map(String::as_str).unwrap_or("");
                    if !self.requirements.iter().any(|requirement| {
                        requirement.id.to_string() == req
                            && requirement.details.criteria.iter().any(|ac| ac.id.to_string() == *criterion)
                    }) && !before.is_some_and(|old| old.get("criterion") == Some(criterion) && old.get("req") == row.get("req")) {
                        return Err("Choose an acceptance criterion from the scenario requirement".into());
                    }
                }
            }
            let filter = row.get("filterTags").map(|text| text.trim()).unwrap_or("");
            let changed = row.get("changedOnly").map(String::as_str).unwrap_or("");
            if section == "suites" {
                if !matches!(changed, "" | "true" | "false")
                    || row.get("orderBy").is_some_and(|order| !matches!(order.as_str(), "" | "Case ID" | "Priority" | "Estimate")) {
                    return Err("Choose valid dynamic suite options".into());
                }
                let mut tags = HashSet::new();
                if !filter.is_empty() && filter.split(',').any(|tag| {
                    let tag = tag.trim();
                    tag.is_empty() || tag.len() > 128 || !tags.insert(tag.to_lowercase())
                }) {
                    return Err("Use distinct non-empty suite tags up to 128 bytes each".into());
                }
            }
            if section == "datasets" {
                let names = row.get("secretEnv").map_or("", String::as_str).trim();
                if !names.is_empty() && names.split(',').any(|name| !env_name(name.trim())) {
                    return Err("Use environment variable names instead of entering secret values".into());
                }
                if ["title", "value", "reference", "notes"].iter().any(|key| {
                    row.get(*key).is_some_and(|text| secret_assignment(text)
                        && !before.is_some_and(|old| old.get(*key) == Some(text)))
                }) {
                    return Err("Replace secret values with environment variable references".into());
                }
            }
            let list = row.get("cases").map_or("", String::as_str);
            if section == "suites" && list.is_empty() && filter.is_empty() && changed != "true" {
                return Err("Select test cases or enter a dynamic suite filter".into());
            }
            if !list.is_empty() {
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
                .chain(std::iter::once(&"datasets"))
                .filter_map(|k| self.catalog.get(*k))
                .flatten()
                .filter_map(|r| r.get("environment"))
                .any(|env| !env.is_empty() && !ids.contains(env.as_str()))
        {
            return Err("Unlink environment records before deleting their configuration".into());
        }
        if section == "configuration" && self.planning.get("types").into_iter().flatten().any(|row| {
            row.get("environmentIds").is_some_and(|links| links.split(',')
                .filter(|id| !id.is_empty()).any(|id| !ids.contains(id)))
        }) {
            return Err("Unlink the environment from Test Types first".into());
        }
        if section == "caseDetails" && self.cases.iter().any(|test| {
            let id = test.id.to_string();
            (!test.details.steps.is_empty() || !test.details.preconditions.is_empty())
                && previous.into_iter().flatten().find(|row| row.get("id") == Some(&id))
                    != rows.iter().find(|row| row.get("id") == Some(&id))
        }) {
            return Err("Edit this versioned procedure in Test Cases".into());
        }
        if section == "datasets" && self.cases.iter().any(|test| {
            test.details.dataset_ids.iter().any(|id| !ids.contains(id.as_str()))
        }) {
            return Err("Unlink this dataset from test cases before deleting it".into());
        }
        if section == "sharedSteps" {
            if self.cases.iter().any(|test| test.details.shared_step_ids.iter().any(|id| !ids.contains(id.as_str()))) {
                return Err("Unlink these shared steps from test cases before deleting them".into());
            }
            for test in &mut self.cases {
                let changed = test.details.shared_step_ids.iter().any(|id| {
                    let old = previous.into_iter().flatten().find(|row| row.get("id") == Some(id));
                    let new = rows.iter().find(|row| row.get("id") == Some(id));
                    ["title", "notes", "value"].iter().any(|key| {
                        old.and_then(|row| row.get(*key)) != new.and_then(|row| row.get(*key))
                    })
                });
                if changed {
                    test.invalidate_definition("Shared steps changed");
                }
            }
        }
        if section == "endpoints" && self.catalog.get("configuration").into_iter().flatten().any(|row|
            row.get("versionEndpoint").filter(|value|!value.is_empty()).is_some_and(|id|
                !rows.iter().any(|endpoint|endpoint.get("id")==Some(id) && endpoint.get("environment")==row.get("id")))) {
            return Err("Unlink the version endpoint from its environment before removing or moving it.".into());
        }
        let changed = super::environment::SECTIONS.contains(&section)
            && self.catalog.get(section).map(Vec::as_slice).unwrap_or(&[]) != rows;
        self.catalog.insert(section.into(), rows);
        if changed { self.environment_changed(section); }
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
