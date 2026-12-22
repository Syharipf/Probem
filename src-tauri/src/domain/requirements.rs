use super::{field, model::*, now, Result, V};
use serde::Deserialize;
use serde_json::json;
use std::collections::{BTreeMap, HashSet};

pub(super) fn attachments(input: &V) -> Result<Vec<String>> {
    let ids = Vec::<String>::deserialize(input).map_err(|_| "Invalid attachment list")?;
    if ids.len() > 50 {
        return Err("Maximum 50 attachments per record".into());
    }
    let mut seen = HashSet::new();
    for token in &ids {
        let valid = token.split_once('-').is_some_and(|(id, name)| {
            id.len() == 32
                && id
                    .bytes()
                    .all(|b| b.is_ascii_digit() || matches!(b, b'a'..=b'f'))
                && (1..=160).contains(&name.len())
                && !name.trim().is_empty()
                && !name.contains(['/', '\\', ':'])
                && !name.ends_with([' ', '.'])
                && !name.chars().any(char::is_control)
        });
        if !valid || !seen.insert(token) {
            return Err("Invalid or duplicate attachment".into());
        }
    }
    Ok(ids)
}

fn criteria(input: &V) -> Result<Vec<Criterion>> {
    let rows = input
        .as_array()
        .filter(|rows| rows.len() <= 100)
        .ok_or("Expected up to 100 acceptance criteria")?;
    let mut ids = HashSet::new();
    rows.iter()
        .map(|row| {
            let mut criterion =
                Criterion::deserialize(row).map_err(|_| "Invalid acceptance criterion")?;
            // Keep IDs exact across the JavaScript IPC boundary.
            if !(1..=9_007_199_254_740_991).contains(&criterion.id) || !ids.insert(criterion.id) {
                return Err("Expected distinct positive criterion IDs".into());
            }
            for value in [
                &mut criterion.text,
                &mut criterion.given,
                &mut criterion.when,
                &mut criterion.then,
            ] {
                if value.len() > 4096 {
                    return Err("Criterion fields cannot exceed 4096 bytes".into());
                }
                *value = value.trim().to_owned();
            }
            match criterion.format {
                CriterionFormat::Text if criterion.text.is_empty() => {
                    return Err("Enter criterion text".into())
                }
                CriterionFormat::Gherkin
                    if criterion.given.is_empty()
                        || criterion.when.is_empty()
                        || criterion.then.is_empty() =>
                {
                    return Err("Complete Given, When and Then".into())
                }
                _ => {}
            }
            Ok(criterion)
        })
        .collect()
}

fn risks(input: &V) -> Result<Vec<RequirementRisk>> {
    let rows = input
        .as_array()
        .filter(|rows| rows.len() <= 100)
        .ok_or("Expected up to 100 risks")?;
    let mut ids = HashSet::new();
    rows.iter()
        .map(|row| {
            let mut risk = RequirementRisk::deserialize(row).map_err(|_| "Invalid risk")?;
            if !(1..=9_007_199_254_740_991).contains(&risk.id) || !ids.insert(risk.id) {
                return Err("Expected distinct positive risk IDs".into());
            }
            if !(1..=5).contains(&risk.likelihood) || !(1..=5).contains(&risk.impact) {
                return Err("Risk likelihood and impact must be integers from 1 to 5".into());
            }
            for value in [&mut risk.title, &mut risk.description, &mut risk.mitigation] {
                if value.len() > 4096 {
                    return Err("Risk fields cannot exceed 4096 bytes".into());
                }
                *value = value.trim().to_owned();
            }
            if risk.title.is_empty() {
                return Err("Enter a risk title".into());
            }
            Ok(risk)
        })
        .collect()
}

const CHECKS: [&str; 6] = [
    "clarity",
    "observable",
    "measurable",
    "data",
    "environment",
    "repeatable",
];

fn testability(input: &V) -> Result<Testability> {
    if !input.is_object() {
        return Err("Expected a testability assessment".into());
    }
    let mut assessment =
        Testability::deserialize(input).map_err(|_| "Invalid testability assessment")?;
    for (key, value) in &assessment.checks {
        if !CHECKS.contains(&key.as_str()) || !matches!(value.as_str(), "Pass" | "Blocked" | "NA") {
            return Err("Unknown testability check or result".into());
        }
    }
    if assessment.notes.len() > 4096 {
        return Err("Testability notes cannot exceed 4096 bytes".into());
    }
    assessment.notes = assessment.notes.trim().to_owned();
    Ok(assessment)
}

fn assessment_changes(before: &V, after: &V) -> String {
    let mut changes = Vec::new();
    for check in CHECKS {
        let current = &after["checks"][check];
        if before["checks"][check] != *current {
            changes.push(format!(
                "{check}: {}",
                current.as_str().unwrap_or("Unchecked")
            ));
        }
    }
    let notes = after["notes"].as_str().unwrap_or_default();
    if before["notes"].as_str().unwrap_or_default() != notes {
        changes.push(
            if notes.is_empty() {
                "Notes cleared"
            } else {
                "Notes updated"
            }
            .into(),
        );
    }
    changes.join(", ")
}

fn clarifications(input: &V, previous: &[Clarification]) -> Result<Vec<Clarification>> {
    let rows = input
        .as_array()
        .filter(|a| a.len() <= 100)
        .ok_or("Expected up to 100 clarifications")?;
    let mut ids = HashSet::new();
    let at = now();
    rows.iter()
        .map(|row| {
            // Read only editable fields. Timestamps come from the stored record or the server clock.
            if !row.is_object() || !row["status"].is_string() {
                return Err("Invalid clarification".into());
            }
            let mut content =
                ClarificationContent::deserialize(row).map_err(|_| "Invalid clarification")?;
            if !(1..=9_007_199_254_740_991).contains(&content.id) || !ids.insert(content.id) {
                return Err("Expected distinct positive clarification IDs".into());
            }
            for field in [
                &mut content.question,
                &mut content.context,
                &mut content.answer,
                &mut content.reference,
            ] {
                if field.len() > 4096 {
                    return Err("Clarification fields cannot exceed 4096 bytes".into());
                }
                *field = field.trim().to_owned();
            }
            if content.question.is_empty() {
                return Err("Enter a question".into());
            }
            if content.status != ClarificationStatus::Open && content.answer.is_empty() {
                return Err(
                    "Enter an answer before marking this question answered or resolved".into(),
                );
            }
            let old = previous.iter().find(|item| item.content.id == content.id);
            Ok(Clarification {
                created_at: old.map_or(&at, |item| &item.created_at).clone(),
                updated_at: old
                    .filter(|item| item.content == content)
                    .map_or(&at, |item| &item.updated_at)
                    .clone(),
                content,
            })
        })
        .collect()
}

fn clarification_changes(before: &V, after: &V) -> String {
    let old = before.as_array().map(Vec::as_slice).unwrap_or_default();
    let current = after
        .as_array()
        .expect("Clarifications serialize as an array");
    let mut changes = Vec::new();
    for item in current {
        let previous = old.iter().find(|row| row["id"] == item["id"]);
        if previous == Some(item) {
            continue;
        }
        let action = if previous.is_some() {
            "updated"
        } else {
            "added"
        };
        let blocking = if item["blocking"] == true {
            ", blocking"
        } else {
            ""
        };
        changes.push(format!(
            "#{} {action} ({}{blocking})",
            item["id"],
            item["status"].as_str().unwrap_or_default()
        ));
    }
    for item in old {
        if !current.iter().any(|row| row["id"] == item["id"]) {
            changes.push(format!("#{} removed", item["id"]));
        }
    }
    match changes.len() {
        0 => "Clarifications reordered".into(),
        1..=4 => changes.join(", "),
        n => format!("{n} changes ({} total)", current.len()),
    }
}

impl Details {
    fn patch(&mut self, data: &V) -> Result<()> {
        if data.get("title").is_some() || self.title.is_empty() {
            self.title = field(data, "title")?.into()
        }
        for (key, value) in [
            ("description", &mut self.description),
            ("module", &mut self.module),
            ("category", &mut self.category),
            ("feature", &mut self.feature),
            ("source", &mut self.source),
            ("assignee", &mut self.assignee),
            ("acceptance", &mut self.acceptance),
            ("risk", &mut self.risk),
            ("questions", &mut self.questions),
        ] {
            if let Some(input) = data.get(key) {
                *value = input
                    .as_str()
                    .filter(|v| v.len() <= 4096)
                    .ok_or_else(|| format!("Invalid {key} (max 4096 bytes)"))?
                    .trim()
                    .to_owned();
            }
        }
        if let Some(value) = data.get("sourceType") {
            self.source_type = match value.as_str() {
                Some(
                    source @ (""
                    | "Personal Idea"
                    | "User Story"
                    | "Business Requirement"
                    | "PRD"
                    | "SRS"
                    | "Figma"
                    | "API Documentation"
                    | "Bug Report"
                    | "Other"),
                ) => source.into(),
                _ => return Err("Invalid source type".into()),
            };
        }
        if let Some(value) = data.get("tags") {
            if value.to_string().len() > 4096 {
                return Err("Tags exceed 4096 bytes".into());
            }
            let tags = value
                .as_array()
                .filter(|list| list.len() <= 50)
                .ok_or("Expected up to 50 tags")?;
            let mut seen = HashSet::new();
            self.tags = tags
                .iter()
                .map(|tag| {
                    let text = tag.as_str().ok_or("Expected tag text")?.trim();
                    if text.is_empty()
                        || text.len() > 128
                        || text.chars().any(char::is_control)
                        || !seen.insert(text.to_lowercase())
                    {
                        return Err("Invalid or duplicate tag (max 128 bytes)".into());
                    }
                    Ok(text.to_owned())
                })
                .collect::<Result<_>>()?;
        }
        if let Some(value) = data.get("kind") {
            self.kind =
                RequirementKind::deserialize(value).map_err(|_| "Invalid requirement kind")?;
        }
        if let Some(value) = data.get("priority") {
            self.priority = Priority::deserialize(value).map_err(|_| "Invalid priority")?;
        }
        if let Some(value) = data.get("status") {
            self.status =
                RequirementStatus::deserialize(value).map_err(|_| "Invalid requirement status")?;
        }
        if let Some(value) = data.get("clarifications") {
            self.clarifications = clarifications(value, &self.clarifications)?;
        }
        if let Some(value) = data.get("testability") {
            self.testability = testability(value)?;
        }
        if let Some(value) = data.get("risks") {
            self.risks = risks(value)?;
        }
        if let Some(value) = data.get("criteria") {
            self.criteria = criteria(value)?;
        }
        if let Some(value) = data.get("attachments") {
            self.attachments = attachments(value)?;
        }
        Ok(())
    }
}

impl Requirement {
    fn record(&mut self, previous: V, was_archived: bool, personal: bool) {
        let mut changes = BTreeMap::new();
        let current = json!(self.details);
        for (key, value) in current
            .as_object()
            .expect("Details serializes as an object")
        {
            if previous[key] == *value
                || previous.is_null()
                    && (value == "" || value.as_array().is_some_and(Vec::is_empty))
            {
                continue;
            }
            if key == "clarifications" {
                changes.insert(key.clone(), clarification_changes(&previous[key], value));
                continue;
            }
            if key == "testability" {
                let summary = assessment_changes(&previous[key], value);
                if !summary.is_empty() {
                    changes.insert(key.clone(), summary);
                }
                continue;
            }
            if key == "risks" {
                changes.insert(
                    key.clone(),
                    format!("Risks updated ({} total)", self.details.risks.len()),
                );
                continue;
            }
            if key == "criteria" {
                changes.insert(
                    key.clone(),
                    format!(
                        "Acceptance criteria updated ({} total)",
                        self.details.criteria.len()
                    ),
                );
                continue;
            }
            changes.insert(
                key.clone(),
                value
                    .as_str()
                    .map(str::to_owned)
                    .unwrap_or_else(|| value.to_string()),
            );
        }
        if self.archived != was_archived {
            changes.insert("archived".into(), self.archived.to_string());
        }
        if changes.is_empty() {
            return;
        }
        let at = now();
        if previous.is_null() {
            self.created_at = Some(at.clone())
        }
        self.updated_at = Some(at.clone());
        self.history.push(Revision {
            version: self.history.len() + 1,
            at,
            actor: if personal { "Personal" } else { "tester" }.into(),
            changes,
        });
    }
}

impl State {
    fn dependencies(&self, data: &V) -> Result<Option<Vec<usize>>> {
        let Some(value) = data.get("dependencies") else {
            return Ok(None);
        };
        let ids = Vec::<usize>::deserialize(value).map_err(|_| "Expected dependency IDs")?;
        if ids.iter().collect::<HashSet<_>>().len() != ids.len() {
            return Err("Duplicate dependency".into());
        }
        // Only a path back to the edited requirement can introduce a cycle.
        let mut pending = ids.clone();
        let mut seen = HashSet::new();
        while let Some(id) = pending.pop() {
            if data["id"] == id {
                return Err("Circular requirement dependency".into());
            }
            if !seen.insert(id) {
                continue;
            }
            let item = id
                .checked_sub(1)
                .and_then(|index| self.requirements.get(index))
                .filter(|item| item.id == id)
                .ok_or("Unknown dependency")?;
            pending.extend(&item.details.dependencies);
        }
        Ok(Some(ids))
    }

    pub(super) fn save_requirement(&mut self, data: &V) -> Result<()> {
        let dependencies = self.dependencies(data)?;
        if data["id"].is_null() {
            let mut item = Requirement {
                id: self.requirements.len() + 1,
                ..Requirement::default()
            };
            item.details.patch(data)?;
            if let Some(ids) = dependencies {
                item.details.dependencies = ids;
            }
            item.record(V::Null, false, self.personal);
            self.requirements.push(item);
        } else {
            let item = self
                .requirements
                .iter_mut()
                .find(|r| data["id"] == r.id)
                .ok_or("Unknown requirement")?;
            if item.archived {
                return Err("Restore the requirement before editing".into());
            }
            let before = json!(item.details);
            item.details.patch(data)?;
            if data.get("risks").is_some() {
                let prefix = format!("{}:", item.id);
                for key in self
                    .planning
                    .get("mitigation")
                    .into_iter()
                    .flatten()
                    .filter_map(|row| row.get("risk"))
                {
                    if let Some(id) = key.strip_prefix(&prefix) {
                        if !item
                            .details
                            .risks
                            .iter()
                            .any(|risk| risk.id.to_string() == id)
                        {
                            return Err(
                                "Unlink this risk in Risk Mitigation before deleting it".into()
                            );
                        }
                    }
                }
            }
            if let Some(ids) = dependencies {
                item.details.dependencies = ids;
            }
            item.record(before, false, self.personal);
        }
        Ok(())
    }

    pub(super) fn import_requirements(&mut self, data: &V) -> Result<()> {
        let items = data["items"]
            .as_array()
            .filter(|a| (1..=1000).contains(&a.len()))
            .ok_or("Import 1–1000 requirements at a time")?;
        for (i, item) in items.iter().enumerate() {
            if !item["id"].is_null() {
                return Err("Import cannot replace existing requirements".into());
            }
            self.save_requirement(item)
                .map_err(|e| format!("Row {}: {e}", i + 1))?;
        }
        Ok(())
    }

    pub(super) fn bulk_requirements(&mut self, data: &V) -> Result<()> {
        let ids = Vec::<usize>::deserialize(&data["ids"]).map_err(|_| "Select requirements")?;
        let mut selected: HashSet<_> = ids.iter().copied().collect();
        if ids.is_empty() || selected.len() != ids.len() {
            return Err("Select distinct requirements".into());
        }
        let archived = data
            .get("archived")
            .map(|v| v.as_bool().ok_or("Invalid archive flag"))
            .transpose()?;
        if archived == Some(true) && self.cases.iter().any(|case| selected.contains(&case.req)) {
            return Err("Cannot archive requirements linked to test cases".into());
        }
        let mut patch = json!({});
        for key in ["status", "priority"] {
            if let Some(value) = data.get(key) {
                patch[key] = value.clone();
            }
        }
        if archived.is_none() && patch == json!({}) {
            return Err("Choose a bulk action".into());
        }
        for item in &mut self.requirements {
            if !selected.remove(&item.id) {
                continue;
            }
            let before = json!(item.details);
            let was_archived = item.archived;
            if was_archived && archived != Some(false) {
                return Err("Restore the requirement before editing".into());
            }
            if let Some(value) = archived {
                item.archived = value;
            }
            item.details.patch(&patch)?;
            item.record(before, was_archived, self.personal);
        }
        if !selected.is_empty() {
            return Err("Unknown requirement".into());
        }
        Ok(())
    }
}
