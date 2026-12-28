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

fn placeholders(criterion: &Criterion) -> HashSet<String> {
    let mut names = HashSet::new();
    for content in [&criterion.given, &criterion.when, &criterion.then] {
        for part in content.split('<').skip(1) {
            if let Some((name, _)) = part.split_once('>') {
                if !name.is_empty() && !name.contains('\n') {
                    names.insert(name.to_owned());
                }
            }
        }
    }
    names
}

fn validate_examples(criterion: &mut Criterion) -> Result<()> {
    if criterion.examples.is_empty() {
        return Ok(());
    }
    if criterion.format != CriterionFormat::Gherkin {
        return Err("Examples are only allowed for Gherkin criteria".into());
    }
    if criterion.examples.len() < 2 {
        return Err("Examples need a header row and at least one data row".into());
    }
    if criterion.examples.len() > 51 {
        return Err("Examples allow at most 50 data rows".into());
    }
    let columns = criterion.examples[0].len();
    if !(1..=10).contains(&columns) {
        return Err("Examples allow 1 to 10 columns".into());
    }
    for row in &mut criterion.examples {
        if row.len() != columns {
            return Err("Example rows must have the same number of columns".into());
        }
        for cell in row {
            if cell.len() > 4096 || cell.contains(['\n', '\r', '\0']) {
                return Err("Example cells must be single-line text up to 4096 bytes".into());
            }
            *cell = cell.trim().to_owned();
        }
    }
    let mut headers = HashSet::new();
    for header in &criterion.examples[0] {
        if header.is_empty() || header.contains(['<', '>', '|']) {
            return Err("Example headers cannot be empty".into());
        }
        if !headers.insert(header.as_str()) {
            return Err("Duplicate example header".into());
        }
    }
    let headers: HashSet<String> = criterion.examples[0].iter().cloned().collect();
    if headers != placeholders(criterion) {
        return Err("Example headers must match criterion <placeholders>".into());
    }
    Ok(())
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
            let mut linked = HashSet::new();
            if criterion
                .case_ids
                .iter()
                .any(|id| *id == 0 || !linked.insert(*id))
            {
                return Err("Expected distinct positive linked case IDs".into());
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
            validate_examples(&mut criterion)?;
            Ok(criterion)
        })
        .collect()
}

pub(super) fn validate_criteria_links(
    criteria: &[Criterion],
    req: usize,
    cases: &[Case],
) -> Result<()> {
    if criteria.iter().any(|criterion| {
        criterion
            .case_ids
            .iter()
            .any(|id| !cases.iter().any(|case| case.id == *id && case.req == req))
    }) {
        return Err("Criterion case links must reference cases of the same requirement".into());
    }
    Ok(())
}

fn validate_assignment(owner: &mut String, due_date: &str) -> Result<()> {
    *owner = owner.trim().to_owned();
    if owner.len() > 256 || owner.chars().any(char::is_control) {
        return Err("Enter a name up to 256 bytes".into());
    }
    if !due_date.is_empty()
        && (due_date.len() != 10
            || chrono::NaiveDate::parse_from_str(due_date, "%Y-%m-%d")
                .ok()
                .is_none_or(|date| date.format("%Y-%m-%d").to_string() != due_date))
    {
        return Err("Enter a valid due date (YYYY-MM-DD)".into());
    }
    Ok(())
}

fn validate_risk_links(risks: &[RequirementRisk], req: usize, cases: &[Case]) -> Result<()> {
    for risk in risks {
        let mut seen = HashSet::new();
        if risk.case_ids.iter().any(|id| {
            !seen.insert(*id) || !cases.iter().any(|case| case.id == *id && case.req == req)
        }) {
            return Err("Risk links must reference distinct tests of the same requirement".into());
        }
    }
    Ok(())
}

fn risks(input: &V, previous: &[RequirementRisk]) -> Result<Vec<RequirementRisk>> {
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
            match (risk.residual_likelihood, risk.residual_impact) {
                (None, None) | (Some(1..=5), Some(1..=5)) => {}
                _ => return Err("Set both residual scores from 1 to 5".into()),
            }
            validate_assignment(&mut risk.owner, &risk.due_date)?;
            let old = previous.iter().find(|item| item.id == risk.id);
            risk.score_history = old.map(|item| item.score_history.clone()).unwrap_or_default();
            risk.defect_id = old.and_then(|item| item.defect_id);
            risk.acceptance = old.and_then(|item| item.acceptance.clone());
            if matches!(risk.status, RiskStatus::Accepted | RiskStatus::PendingApproval) {
                let old = old.filter(|item| item.status == risk.status)
                    .ok_or("Use Accept risk to record a decision and expiry")?;
                if super::governance::evidence(0, &risk) != super::governance::evidence(0, old) {
                    risk.status = RiskStatus::Open;
                    risk.acceptance = None;
                }
            } else {
                risk.acceptance = None;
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
    if assessment.notes.is_empty()
        && assessment
            .checks
            .values()
            .any(|value| matches!(value.as_str(), "Blocked" | "NA"))
    {
        return Err("Explain Blocked and N/A checks in Review notes".into());
    }
    validate_assignment(&mut assessment.owner, &assessment.due_date)?;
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
    for (key, label) in [("owner", "Owner"), ("dueDate", "Due date")] {
        if before[key].as_str().unwrap_or_default() != after[key].as_str().unwrap_or_default() {
            changes.push(format!("{label} updated"));
        }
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
            validate_assignment(&mut content.assignee, &content.due_date)?;
            validate_assignment(&mut content.decided_by, "")?;
            if content.requirement_ids.len() > 100
                || content.requirement_ids.iter().any(|id| *id == 0)
                || content.requirement_ids.iter().collect::<HashSet<_>>().len() != content.requirement_ids.len()
            {
                return Err("Select up to 100 distinct related requirements".into());
            }
            let old = previous.iter().find(|item| item.content.id == content.id);
            let resolved_at = if content.status != ClarificationStatus::Resolved {
                None
            } else if let Some(old) = old.filter(|item| item.content.status == ClarificationStatus::Resolved
                && item.content.answer == content.answer && item.content.decided_by == content.decided_by) {
                old.resolved_at.clone()
            } else {
                Some(at.clone())
            };
            Ok(Clarification {
                created_at: old.map_or(&at, |item| &item.created_at).clone(),
                updated_at: old
                    .filter(|item| item.content == content)
                    .map_or(&at, |item| &item.updated_at)
                    .clone(),
                replies: old.map(|item| item.replies.clone()).unwrap_or_default(),
                criterion_id: old.and_then(|item| item.criterion_id),
                resolved_at,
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
            self.risks = risks(value, &self.risks)?;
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

fn criterion_changed(before: &Criterion, after: &Criterion) -> bool {
    before.format != after.format
        || before.text != after.text
        || before.given != after.given
        || before.when != after.when
        || before.then != after.then
        || before.examples != after.examples
}

fn changed_criterion_cases(before: &[Criterion], after: &[Criterion]) -> HashSet<usize> {
    let mut changed = HashSet::new();
    for old in before {
        match after.iter().find(|criterion| criterion.id == old.id) {
            None => changed.extend(&old.case_ids),
            Some(new) if criterion_changed(old, new) => {
                changed.extend(&old.case_ids);
                changed.extend(&new.case_ids);
            }
            _ => {}
        }
    }
    changed
}

fn next_analysis_id(ids: impl Iterator<Item = u64>) -> Result<u64> {
    ids.max()
        .unwrap_or(0)
        .checked_add(1)
        .filter(|id| *id <= 9_007_199_254_740_991)
        .ok_or_else(|| "Identifier limit reached".into())
}

impl Requirement {
    fn analysis_action(&mut self, data: &V, personal: bool) -> Result<()> {
        let details = &mut self.details;
        if data["clarifyBlocker"] == true {
            let assessment = &details.testability;
            if !assessment.checks.values().any(|value| value == "Blocked")
                || assessment.notes.is_empty()
            {
                return Err("Save a blocked assessment with notes first".into());
            }
            if details.clarifications.len() >= 100 {
                return Err("Maximum 100 clarifications".into());
            }
            let question = format!("How can we unblock testing for REQ-{:03}?", self.id);
            if details.clarifications.iter().any(|row| {
                row.content.question == question
                    && row.content.context == assessment.notes
                    && row.content.status != ClarificationStatus::Resolved
            }) {
                return Err("A clarification is already open for these notes".into());
            }
            let id = next_analysis_id(details.clarifications.iter().map(|row| row.content.id))?;
            let at = now();
            details.clarifications.push(Clarification {
                content: ClarificationContent {
                    id,
                    question,
                    context: assessment.notes.clone(),
                    answer: String::new(),
                    reference: "Testability review".into(),
                    status: ClarificationStatus::Open,
                    blocking: true,
                    assignee: assessment.owner.clone(),
                    due_date: assessment.due_date.clone(),
                    requirement_ids: vec![],
                    decided_by: String::new(),
                },
                created_at: at.clone(),
                updated_at: at,
                replies: vec![],
                criterion_id: None,
                resolved_at: None,
            });
        }
        if let Some(reply) = data.get("clarificationReply") {
            let row = details
                .clarifications
                .iter_mut()
                .find(|row| reply["questionId"] == row.content.id)
                .ok_or("Unknown clarification")?;
            if row.replies.len() >= 200 {
                return Err("Maximum 200 replies per clarification".into());
            }
            let text = field(reply, "text")?.to_owned();
            let at = now();
            row.updated_at = at.clone();
            row.replies.push(ClarificationReply {
                text,
                at,
                actor: if personal { "Personal" } else { "Team member" }.into(),
            });
        }
        if let Some(id) = data.get("promoteClarification") {
            let index = details
                .clarifications
                .iter()
                .position(|row| *id == row.content.id)
                .ok_or("Unknown clarification")?;
            let row = &details.clarifications[index];
            if row.content.status != ClarificationStatus::Resolved
                || row.content.answer.trim().is_empty()
            {
                return Err("Resolve the question before creating an acceptance criterion".into());
            }
            if row.criterion_id.is_some() {
                return Err("This clarification already has an acceptance criterion".into());
            }
            if details.criteria.len() >= 100 {
                return Err("Maximum 100 acceptance criteria".into());
            }
            let id = next_analysis_id(
                details.criteria.iter().map(|item| item.id).chain(
                    details
                        .clarifications
                        .iter()
                        .filter_map(|item| item.criterion_id),
                ),
            )?;
            let row = &mut details.clarifications[index];
            details.criteria.push(Criterion {
                id,
                format: CriterionFormat::Text,
                text: row.content.answer.clone(),
                given: String::new(),
                when: String::new(),
                then: String::new(),
                case_ids: vec![],
                examples: vec![],
            });
            row.criterion_id = Some(id);
            row.updated_at = now();
        }
        Ok(())
    }

    fn record(
        &mut self,
        previous: V,
        was_archived: bool,
        personal: bool,
        cases: &mut [Case],
    ) -> Result<()> {
        let criteria_before: Vec<Criterion> =
            serde_json::from_value(previous["criteria"].clone()).unwrap_or_default();
        for question in &mut self.details.clarifications {
            if question
                .criterion_id
                .is_some_and(|id| !self.details.criteria.iter().any(|row| row.id == id))
            {
                question.criterion_id = None;
            }
        }
        let current = json!(self.details);
        let review_stale = !previous.is_null()
            && ([
                "title",
                "description",
                "kind",
                "source",
                "sourceType",
                "dependencies",
                "attachments",
                "acceptance",
            ]
            .iter()
            .any(|key| previous[*key] != current[*key])
                || criteria_before.len() != self.details.criteria.len()
                || criteria_before.iter().any(|old| {
                    self.details
                        .criteria
                        .iter()
                        .find(|row| row.id == old.id)
                        .is_none_or(|row| criterion_changed(old, row))
                }));
        let reset_review = review_stale && !self.details.testability.checks.is_empty();
        if reset_review {
            self.details.testability.checks.clear();
        }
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
                let summary = if reset_review {
                    "Review reset after requirement or AC edit".into()
                } else {
                    assessment_changes(&previous[key], value)
                };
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
        let affects_approval = |key: &str| {
            !matches!(
                key,
                "status" | "comments" | "clarifications" | "testability" | "risks"
            )
        };
        let reapprove =
            previous["status"] == "Approved" && changes.keys().any(|key| affects_approval(key));
        let invalidate_all = reapprove
            && changes
                .keys()
                .any(|key| affects_approval(key) && key != "criteria");
        if reapprove {
            self.details.status = RequirementStatus::InReview;
            changes.insert("status".into(), "In Review".into());
        }
        if matches!(self.details.status, RequirementStatus::Approved)
            && previous["status"] != "Approved"
            && (self.details.description.trim().is_empty()
                || self.details.source.trim().is_empty()
                || (self.details.criteria.is_empty() && self.details.acceptance.trim().is_empty()))
        {
            return Err(format!("REQ-{:03}: approval requires a description, source reference and acceptance criteria", self.id));
        }
        if self.archived != was_archived {
            changes.insert("archived".into(), self.archived.to_string());
        }
        if changes.is_empty() {
            return Ok(());
        }
        // Legacy criteria had only requirement-level coverage.
        if invalidate_all
            || (previous["status"] == "Approved"
                && changes.contains_key("criteria")
                && criteria_before.iter().all(|row| row.case_ids.is_empty())
                && self
                    .details
                    .criteria
                    .iter()
                    .all(|row| row.case_ids.is_empty())
                && criteria_before.iter().any(|old| {
                    self.details
                        .criteria
                        .iter()
                        .find(|row| row.id == old.id)
                        .is_none_or(|new| criterion_changed(old, new))
                }))
        {
            for case in cases.iter_mut().filter(|case| case.req == self.id) {
                case.invalidate_definition("Linked requirement or acceptance criterion changed");
            }
        } else {
            let changed = changed_criterion_cases(&criteria_before, &self.details.criteria);
            let requirement_edited = !previous.is_null() && [
                "title","description","kind","source","sourceType","dependencies","attachments","acceptance"
            ].iter().any(|key| changes.contains_key(*key));
            for case in cases
                .iter_mut()
                .filter(|case| case.req == self.id && (changed.contains(&case.id)
                    || requirement_edited && case.details.review.is_some()))
            {
                case.invalidate_definition("Linked requirement or acceptance criterion changed");
            }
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
        Ok(())
    }
}

impl Requirement {
    pub(super) fn record_risk_scores(&mut self, revision: u64, build: &str) {
        for risk in &mut self.details.risks {
            let score = risk.likelihood * risk.impact;
            let residual = risk.residual_likelihood.zip(risk.residual_impact).map(|(l, i)| l * i);
            if risk.score_history.last().is_some_and(|last| last.score == score
                && last.residual == residual && last.build == build && last.revision == revision) {
                continue;
            }
            if risk.score_history.len() >= 100 { risk.score_history.remove(0); }
            risk.score_history.push(RiskScore { revision, build: build.into(), at: now(), score, residual });
        }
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
            let index = self
                .requirements
                .binary_search_by_key(&id, |r| r.id)
                .map_err(|_| "Unknown dependency")?;
            let item = &self.requirements[index];
            pending.extend(&item.details.dependencies);
        }
        Ok(Some(ids))
    }

    pub(super) fn accept_risk(&mut self, data: &V) -> Result<()> {
        let reason = field(data, "reason")?.to_owned();
        let until = field(data, "until")?;
        validate_assignment(&mut String::new(), until)?;
        if until < chrono::Local::now().format("%Y-%m-%d").to_string().as_str() {
            return Err("Risk acceptance requires an expiry today or later".into());
        }
        let by = self.audit_actor(data)?;
        let item = self.requirements.iter_mut().find(|r| data["id"] == r.id && !r.archived)
            .ok_or("Choose an active requirement")?;
        let evidence = super::governance::evidence(item.id, item.details.risks.iter()
            .find(|risk| data["riskId"] == risk.id)
            .ok_or("Unknown risk")?);
        let risk = item.details.risks.iter_mut().find(|risk| data["riskId"] == risk.id)
            .ok_or("Unknown risk")?;
        if risk.status == RiskStatus::Closed { return Err("Reopen the risk before accepting it".into()); }
        let personal = self.personal;
        let pending = !personal &&
            (super::governance::critical(risk) || self.closure.settings.require_risk_signoff);
        risk.status = if pending { RiskStatus::PendingApproval } else { RiskStatus::Accepted };
        let at = now();
        let verb = if pending { "Proposed acceptance for" } else { "Accepted" };
        let decision = format!("{verb} R-{:03} through {until}. {reason}", risk.id);
        risk.acceptance = Some(RiskAcceptance {
            by: by.clone(), at: at.clone(), reason, until: until.into(),
            revision: self.revision, evidence, personal, approvals: vec![],
        });
        item.record_risk_scores(self.revision, &self.build);
        item.updated_at = Some(at.clone());
        item.history.push(Revision {
            version: item.history.len() + 1, at, actor: by,
            changes: BTreeMap::from([("risks".into(), decision)]),
        });
        Ok(())
    }

    pub(super) fn endorse_risk(&mut self, data: &V) -> Result<()> {
        let note = field(data, "note")?.to_owned();
        let actor = self.audit_actor(data)?;
        let role = self.audit_role(data);
        if !matches!(role.as_str(), "pm" | "lead" | "personal") {
            return Err("Your project role cannot endorse a risk acceptance".into());
        }
        let revision = self.revision;
        let build = self.build.clone();
        let item = self.requirements.iter_mut().find(|r| data["id"] == r.id && !r.archived)
            .ok_or("Choose an active requirement")?;
        let critical = item.details.risks.iter()
            .find(|risk| data["riskId"] == risk.id)
            .is_some_and(super::governance::critical);
        let risk = item.details.risks.iter_mut().find(|risk| data["riskId"] == risk.id)
            .ok_or("Unknown risk")?;
        let at = now();
        if risk.status != RiskStatus::PendingApproval
            || !super::governance::fresh(item.id, risk, revision, chrono::Utc::now())
        {
            return Err("This risk acceptance is stale. Record a current acceptance first.".into());
        }
        let acceptance = risk.acceptance.as_mut().ok_or("Record a risk acceptance proposal first")?;
        if actor.eq_ignore_ascii_case(&acceptance.by) {
            return Err("A risk acceptance needs a second, distinct person".into());
        }
        if critical && role != "pm" {
            return Err("Critical risks require a Product manager endorsement".into());
        }
        if acceptance.approvals.iter().any(|approval|
            approval.actor.eq_ignore_ascii_case(&actor)
                && approval.revision == acceptance.revision
                && approval.evidence == acceptance.evidence)
        {
            return Err("You already endorsed this risk acceptance".into());
        }
        acceptance.approvals.push(RiskApproval {
            actor: actor.clone(), role, at: at.clone(), revision,
            evidence: acceptance.evidence.clone(), note,
        });
        if acceptance.approvals.len() > 20 {
            acceptance.approvals.remove(0);
        }
        if super::governance::complete(item.id, risk, revision, &self.closure.settings, chrono::Utc::now()) {
            risk.status = RiskStatus::Accepted;
        }
        let endorsed_id = risk.id;
        item.record_risk_scores(revision, &build);
        item.updated_at = Some(at.clone());
        item.history.push(Revision {
            version: item.history.len() + 1, at, actor,
            changes: BTreeMap::from([("risks".into(), format!("Endorsed R-{endorsed_id:03}"))]),
        });
        Ok(())
    }

    pub(super) fn risk_from_defect(&mut self, data: &V) -> Result<()> {
        let defect = self.defects.iter().find(|item| data["defectId"] == item.id)
            .ok_or("Unknown defect")?;
        let impact = match defect.severity.as_deref() {
            Some("Critical") => 5,
            Some("High") => 4,
            _ => return Err("Choose a High or Critical defect".into()),
        };
        let case = self.cases.iter().find(|item| item.id == defect.case).ok_or("Unknown test case")?;
        let req_id = case.req;
        let case_id = case.id;
        let defect_id = defect.id;
        let item = self.requirements.iter_mut().find(|item| item.id == req_id && !item.archived)
            .ok_or("Choose an active requirement")?;
        if item.details.risks.iter().any(|item| item.defect_id == Some(defect_id)) {
            return Err("This defect already has a risk".into());
        }
        if item.details.risks.len() >= 100 { return Err("Maximum 100 risks per requirement".into()); }
        let id = next_analysis_id(item.details.risks.iter().map(|row| row.id))?;
        let before = json!(item.details);
        item.details.risks.push(RequirementRisk {
            id, title: defect.title.clone(), description: format!("From DEF-{defect_id:03}. Review likelihood and impact before triage."),
            category: RiskCategory::Functional, likelihood: 3, impact, mitigation: String::new(),
            status: RiskStatus::Open, acceptance: None, score_history: vec![], defect_id: Some(defect_id),
            residual_likelihood: None, residual_impact: None, case_ids: vec![case_id],
            owner: defect.owner.clone().unwrap_or_default(), due_date: String::new(),
        });
        item.record_risk_scores(self.revision, &self.build);
        item.record(before, false, self.personal, &mut self.cases)?;
        Ok(())
    }

    pub(super) fn save_requirement(&mut self, data: &V) -> Result<()> {
        let dependencies = self.dependencies(data)?;
        let known: HashSet<_> = self.requirements.iter().map(|item| item.id).collect();
        if data["id"].is_null() {
            self.last_requirement_id = self
                .highest_requirement_id()
                .checked_add(1)
                .ok_or("Requirement ID limit reached")?;
            let mut item = Requirement {
                id: self.last_requirement_id,
                ..Requirement::default()
            };
            item.details.patch(data)?;
            validate_criteria_links(&item.details.criteria, item.id, &self.cases)?;
            validate_risk_links(&item.details.risks, item.id, &self.cases)?;
            if let Some(ids) = dependencies {
                item.details.dependencies = ids;
            }
            if item.details.clarifications.iter().any(|row| row.content.requirement_ids.iter().any(|id| *id == item.id || !known.contains(id))) {
                return Err("Choose related requirements from this project".into());
            }
            item.record_risk_scores(self.revision, &self.build);
            item.record(V::Null, false, self.personal, &mut self.cases)?;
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
            if data.get("risks").is_some() {
                item.record_risk_scores(self.revision, &self.build);
            }
            item.details.patch(data)?;
            item.analysis_action(data, self.personal)?;
            validate_criteria_links(&item.details.criteria, item.id, &self.cases)?;
            validate_risk_links(&item.details.risks, item.id, &self.cases)?;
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
            if item.details.clarifications.iter().any(|row| row.content.requirement_ids.iter().any(|id| *id == item.id || !known.contains(id))) {
                return Err("Choose related requirements from this project".into());
            }
            if data.get("risks").is_some() { item.record_risk_scores(self.revision, &self.build); }
            item.record(before, false, self.personal, &mut self.cases)?;
        }
        Ok(())
    }

    pub(super) fn import_requirements(&mut self, data: &V) -> Result<()> {
        let items = data["items"]
            .as_array()
            .filter(|a| (1..=1000).contains(&a.len()))
            .ok_or("Import 1–1000 requirements at a time")?;
        let mut seen = HashSet::new();
        for (i, item) in items.iter().enumerate() {
            if !item["id"].is_null() {
                let id = item["id"].as_u64().ok_or("Invalid requirement ID")?;
                if data["updateExisting"] != true
                    || !seen.insert(id)
                    || !self
                        .requirements
                        .iter()
                        .any(|r| r.id as u64 == id && !r.archived)
                {
                    return Err(format!(
                        "Row {}: select a unique, active requirement to update",
                        i + 1
                    ));
                }
            }
        }
        for (i, item) in items.iter().enumerate() {
            self.save_requirement(item)
                .map_err(|e| format!("Row {}: {e}", i + 1))?;
        }
        Ok(())
    }

    // Older projects have no counter. Records are appended in ID order.
    fn highest_requirement_id(&self) -> usize {
        self.last_requirement_id
            .max(self.requirements.last().map_or(0, |r| r.id))
    }

    pub(super) fn delete_requirements(&mut self, data: &V) -> Result<()> {
        let ids = Vec::<usize>::deserialize(&data["ids"]).map_err(|_| "Select requirements")?;
        let selected: HashSet<_> = ids.iter().copied().collect();
        if ids.is_empty() || selected.len() != ids.len() {
            return Err("Select distinct requirements".into());
        }
        if self
            .requirements
            .iter()
            .filter(|r| selected.contains(&r.id))
            .count()
            != ids.len()
        {
            return Err("Unknown requirement".into());
        }
        if self.cases.iter().any(|c| selected.contains(&c.req)) {
            return Err("Cannot delete requirements linked to test cases".into());
        }
        if self
            .scope
            .requirements
            .iter()
            .any(|id| selected.contains(id))
        {
            return Err("Remove the selected requirements from project scope first".into());
        }
        if self.requirements.iter().any(|r| {
            !selected.contains(&r.id)
                && r.details
                    .dependencies
                    .iter()
                    .any(|id| selected.contains(id))
        }) {
            return Err("Another requirement depends on this selection".into());
        }
        if self.requirements.iter().any(|r| !selected.contains(&r.id) &&
            r.details.clarifications.iter().any(|question| question.content.requirement_ids
                .iter().any(|id| selected.contains(id)))) {
            return Err("Unlink these requirements from shared questions first".into());
        }
        let linked = |key: &str| key.parse::<usize>().is_ok_and(|id| selected.contains(&id));
        if self.planning.values().flatten().any(|row| {
            row.get("requirementIds").is_some_and(|ids| ids.split(',').any(linked))
                || row.get("techniqueRequirement").is_some_and(|id| linked(id))
        }) {
            return Err("Unlink the selected requirements from Planning first".into());
        }
        if self
            .catalog
            .values()
            .flatten()
            .any(|row| row.get("req").is_some_and(|id| linked(id)))
        {
            return Err("Unlink the selected requirements from the catalog first".into());
        }
        if self
            .planning
            .get("mitigation")
            .into_iter()
            .flatten()
            .filter_map(|row| row.get("risk")?.split_once(':'))
            .any(|(id, _)| linked(id))
        {
            return Err("Unlink the selected risks in Risk Mitigation first".into());
        }
        self.last_requirement_id = self.highest_requirement_id();
        self.requirements.retain(|r| !selected.contains(&r.id));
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
        for key in ["status", "priority", "assignee", "module", "feature"] {
            if let Some(value) = data.get(key) {
                patch[key] = value.clone();
            }
        }
        if data.get("addTag").is_some() && data.get("removeTag").is_some() {
            return Err("Choose one tag action".into());
        }
        let tag = data
            .get("addTag")
            .or_else(|| data.get("removeTag"))
            .map(|value| {
                value
                    .as_str()
                    .map(str::trim)
                    .filter(|text| {
                        !text.is_empty() && text.len() <= 128 && !text.chars().any(char::is_control)
                    })
                    .ok_or("Invalid tag (max 128 bytes)")
            })
            .transpose()?;
        if archived.is_none() && tag.is_none() && patch == json!({}) {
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
            if let Some(tag) = tag {
                let mut tags = item.details.tags.clone();
                let key = tag.to_lowercase();
                if data.get("removeTag").is_some() {
                    tags.retain(|value| value.to_lowercase() != key);
                } else if !tags.iter().any(|value| value.to_lowercase() == key) {
                    tags.push(tag.to_owned());
                }
                patch["tags"] = json!(tags);
            }
            item.details.patch(&patch)?;
            item.record(before, was_archived, self.personal, &mut self.cases)?;
        }
        if !selected.is_empty() {
            return Err("Unknown requirement".into());
        }
        Ok(())
    }
}
