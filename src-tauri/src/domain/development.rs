use super::{field, model::*, now, Result, V};
use serde::Deserialize;
use serde_json::json;
use std::collections::HashSet;

impl Case {
    pub(super) fn release_role(&self) -> Gate {
        if self.gate == Gate::Optional {
            Gate::Optional
        } else {
            Gate::Mandatory
        }
    }

    pub(super) fn performance(&self) -> bool {
        self.gate == Gate::Latency || self.details.test_type == Some(TestType::Performance)
    }

    pub(super) fn ready(&self) -> bool {
        self.details
            .review
            .is_none_or(|review| review == CaseReview::Ready)
    }

    pub(super) fn version(&self) -> u32 {
        self.details.version.unwrap_or(1)
    }

    pub(super) fn invalidate_definition(&mut self, summary: &str) {
        let version = self.version();
        let mut definition = json!(self);
        if let Some(values) = definition.as_object_mut() {
            values.remove("history");
        }
        self.details.history.push(CaseRevision {
            version,
            at: now(),
            summary: summary.into(),
            snapshot: definition,
        });
        if self.details.history.len() > 50 {
            self.details.history.remove(0);
        }
        self.details.version = Some(version.saturating_add(1));
        // Legacy cases keep their previous workflow while stale results are excluded.
        if self.details.review.is_some() {
            self.details.review = Some(CaseReview::InReview);
        }
        self.needs_retest = true;
    }
}

fn case_settings(data: &V) -> Result<CaseDetails> {
    let mut settings = CaseDetails::deserialize(data).map_err(|_| "Invalid case details")?;
    settings.history.clear();
    settings.version = None;
    if [&settings.steps, &settings.preconditions]
        .iter()
        .any(|text| text.len() > 4096)
        || settings.owner.len() > 256
        || settings.owner.chars().any(char::is_control)
        || settings.step_expected.len() > 100
        || settings.step_expected.iter().any(|v| v.len() > 4096)
        || settings
            .estimate_minutes
            .is_some_and(|n| !n.is_finite() || !(0. ..=100000.).contains(&n))
    {
        return Err("Invalid test procedure, owner or duration".into());
    }
    if !matches!(
        settings.priority.as_str(),
        "" | "Critical" | "High" | "Medium" | "Low"
    ) {
        return Err("Invalid case priority".into());
    }
    if !settings.step_expected.is_empty()
        && settings.step_expected.len()
            != settings
                .steps
                .lines()
                .filter(|v| !v.trim().is_empty())
                .count()
    {
        return Err("Provide one expected result slot per test step".into());
    }
    if settings.tags.len() > 50
        || settings.tags.iter().any(|tag| {
            tag.trim().is_empty() || tag.len() > 128 || tag.chars().any(char::is_control)
        })
        || settings
            .tags
            .iter()
            .map(|tag| tag.to_lowercase())
            .collect::<HashSet<_>>()
            .len()
            != settings.tags.len()
    {
        return Err("Choose up to 50 distinct valid tags".into());
    }
    Ok(settings)
}

fn links(input: &V) -> Result<Option<Vec<usize>>> {
    let list = if let Some(items) = input.get("criterionIds") {
        Vec::<usize>::deserialize(items).map_err(|_| "Invalid acceptance criterion IDs")?
    } else if let Some(id) = input.get("criterionId") {
        vec![usize::deserialize(id).map_err(|_| "Invalid acceptance criterion ID")?]
    } else {
        return Ok(None);
    };
    if list.len() > 100 || list.iter().collect::<HashSet<_>>().len() != list.len() {
        return Err("Choose up to 100 distinct acceptance criteria".into());
    }
    Ok(Some(list))
}

impl State {
    fn validate_case_dependencies(&self, settings: &CaseDetails) -> Result<()> {
        for (ids, section) in [
            (&settings.dataset_ids, "datasets"),
            (&settings.shared_step_ids, "sharedSteps"),
        ] {
            if ids.len() > 50
                || ids.iter().collect::<HashSet<_>>().len() != ids.len()
                || ids.iter().any(|id| {
                    !self
                        .catalog
                        .get(section)
                        .into_iter()
                        .flatten()
                        .any(|row| row.get("id") == Some(id))
                })
            {
                return Err(format!("Choose distinct existing {section} records"));
            }
        }
        Ok(())
    }

    fn set_case_criteria(
        &mut self,
        req: usize,
        id: usize,
        selected: Option<Vec<usize>>,
    ) -> Result<()> {
        let Some(selected) = selected else {
            return Ok(());
        };
        let owner = self
            .requirements
            .iter_mut()
            .find(|r| r.id == req && !r.archived)
            .ok_or("Unknown active requirement")?;
        if selected.iter().any(|criterion| {
            !owner
                .details
                .criteria
                .iter()
                .any(|row| row.id as usize == *criterion)
        }) {
            return Err("Choose acceptance criteria from the case requirement".into());
        }
        for row in &mut owner.details.criteria {
            if selected.contains(&(row.id as usize)) {
                if !row.case_ids.contains(&id) {
                    row.case_ids.push(id);
                }
            } else {
                row.case_ids.retain(|case| *case != id);
            }
        }
        Ok(())
    }

    pub(super) fn add_development_case(&mut self, data: &V) -> Result<usize> {
        let req = self
            .requirements
            .iter()
            .find(|r| data["req"] == r.id && !r.archived)
            .ok_or("Unknown requirement")?
            .id;
        let key = field(data, "key")?;
        if self.cases.iter().any(|case| case.key == key) {
            return Err("Mapping key already used".into());
        }
        let mut gate = Gate::deserialize(&data["gate"]).map_err(|_| "Invalid release role")?;
        let mut details = case_settings(data)?;
        if gate == Gate::Latency {
            if details.test_type == Some(TestType::Functional) {
                return Err("Latency maps to performance".into());
            }
            details.test_type = Some(TestType::Performance);
            gate = Gate::Mandatory;
        }
        if details.review == Some(CaseReview::Ready) {
            return Err("Review this case before marking it ready".into());
        }
        if details.review.is_none() && data.get("testType").is_some() {
            details.review = Some(CaseReview::Draft);
        }
        self.validate_case_dependencies(&details)?;
        let id = self.cases.len() + 1;
        self.set_case_criteria(req, id, links(data)?)?;
        if let Some(risk_id) = data.get("riskId") {
            let risk = self
                .requirements
                .iter_mut()
                .find(|r| r.id == req)
                .unwrap()
                .details
                .risks
                .iter_mut()
                .find(|r| risk_id.as_u64() == Some(r.id))
                .ok_or("Unknown risk for this requirement")?;
            risk.case_ids.push(id);
        }
        if data.get("steps").is_some() || data.get("preconditions").is_some() {
            let catalog = self.catalog.entry("caseDetails".into()).or_default();
            if catalog.len() < 200 {
                catalog.push(
                    [
                        ("id".into(), id.to_string()),
                        ("title".into(), field(data, "title")?.into()),
                        ("notes".into(), details.steps.clone()),
                        ("value".into(), details.preconditions.clone()),
                    ]
                    .into_iter()
                    .collect(),
                );
            }
        }
        self.cases.push(Case {
            id,
            req,
            key: key.into(),
            title: field(data, "title")?.into(),
            expected: field(data, "expected")?.into(),
            gate,
            details,
            needs_retest: false,
        });
        Ok(id)
    }

    pub(super) fn update_development_case(&mut self, data: &V) -> Result<()> {
        let index = self
            .cases
            .iter()
            .position(|row| data["id"] == row.id)
            .ok_or("Unknown test case")?;
        let current = &self.cases[index];
        let (id, req) = (current.id, current.req);
        if data.get("req").is_some() && data["req"] != req
            || data.get("key").is_some() && data["key"] != current.key
        {
            return Err("The requirement and mapping key are fixed for an existing case".into());
        }
        let mut merged = json!(current.details);
        if current.gate == Gate::Latency && merged.get("testType").is_none() {
            merged["testType"] = json!("performance");
        }
        for key in [
            "testType",
            "review",
            "steps",
            "preconditions",
            "stepExpected",
            "owner",
            "priority",
            "tags",
            "estimateMinutes",
            "datasetIds",
            "sharedStepIds",
        ] {
            if let Some(value) = data.get(key) {
                merged[key] = value.clone();
            }
        }
        if let Some(row) = self
            .catalog
            .get("caseDetails")
            .into_iter()
            .flatten()
            .find(|row| row.get("id").is_some_and(|v| v == &id.to_string()))
        {
            for (key, old) in [("steps", "notes"), ("preconditions", "value")] {
                if merged.get(key).is_none() {
                    if let Some(value) = row.get(old) {
                        merged[key] = json!(value);
                    }
                }
            }
        }
        let mut details = case_settings(&merged)?;
        self.validate_case_dependencies(&details)?;
        let title = if data.get("title").is_some() {
            field(data, "title")?
        } else {
            &current.title
        }
        .to_owned();
        let expected = if data.get("expected").is_some() {
            field(data, "expected")?
        } else {
            &current.expected
        }
        .to_owned();
        let gate = data
            .get("gate")
            .map(Gate::deserialize)
            .transpose()
            .map_err(|_| "Invalid release role")?
            .unwrap_or(current.gate);
        if gate == Gate::Latency && details.test_type == Some(TestType::Functional) {
            return Err("Choose a separate performance test type".into());
        }
        let selection = links(data)?;
        let owner = self
            .requirements
            .iter()
            .find(|r| r.id == req && !r.archived)
            .ok_or("Unknown requirement")?;
        let old_criteria: HashSet<_> = owner
            .details
            .criteria
            .iter()
            .filter(|c| c.case_ids.contains(&id))
            .map(|c| c.id as usize)
            .collect();
        let prior = &current.details;
        let changed = title != current.title
            || expected != current.expected
            || gate != current.gate
            || (details.test_type == Some(TestType::Performance)) != current.performance()
                && gate != Gate::Latency
            || details.steps != prior.steps
            || details.preconditions != prior.preconditions
            || details.step_expected != prior.step_expected
            || details.dataset_ids != prior.dataset_ids
            || details.shared_step_ids != prior.shared_step_ids
            || selection
                .as_ref()
                .is_some_and(|ids| ids.iter().copied().collect::<HashSet<_>>() != old_criteria);
        if details.review == Some(CaseReview::Ready)
            && (prior.review == Some(CaseReview::Draft)
                || prior.review == Some(CaseReview::InReview) && changed)
        {
            return Err("Save the case for review before approving it".into());
        }
        let current = &mut self.cases[index];
        if changed {
            current.invalidate_definition("Case definition changed");
            if details.review != Some(CaseReview::Draft) {
                details.review = Some(CaseReview::InReview);
            }
        }
        details.version = current.details.version;
        details.history = std::mem::take(&mut current.details.history);
        current.title = title;
        current.expected = expected;
        current.gate = gate;
        current.details = details;
        if let Some(row) = self
            .catalog
            .get_mut("caseDetails")
            .into_iter()
            .flatten()
            .find(|row| row.get("id").is_some_and(|v| v == &id.to_string()))
        {
            row.insert("title".into(), current.title.clone());
            row.insert("notes".into(), current.details.steps.clone());
            row.insert("value".into(), current.details.preconditions.clone());
        }
        self.set_case_criteria(req, id, selection)
    }

    pub(super) fn batch_development_cases(&mut self, data: &V) -> Result<()> {
        let rows = data["rows"]
            .as_array()
            .filter(|r| (1..=200).contains(&r.len()))
            .ok_or("Expected 1–200 case rows")?;
        let mut seen = HashSet::new();
        let mut added = Vec::new();
        for (index, row) in rows.iter().enumerate() {
            if row.get("id").is_some() {
                let id = row["id"]
                    .as_u64()
                    .filter(|id| seen.insert(*id))
                    .ok_or("Duplicate or invalid case ID")?;
                if data.get("scenarioId").is_some() || id == 0 {
                    return Err("Scenario batches create new cases".into());
                }
                self.update_development_case(row)
                    .map_err(|e| format!("Row {}: {e}", index + 1))?;
            } else {
                let id = self
                    .add_development_case(row)
                    .map_err(|e| format!("Row {}: {e}", index + 1))?;
                added.push((id, row["req"].to_string()));
            }
        }
        if let Some(id) = data.get("scenarioId").and_then(V::as_str) {
            let scenario = self
                .catalog
                .get_mut("scenarios")
                .into_iter()
                .flatten()
                .find(|row| row.get("id").is_some_and(|value| value == id))
                .ok_or("Save the scenario first")?;
            if added
                .iter()
                .any(|(_, req)| scenario.get("req") != Some(req))
            {
                return Err("Cases must belong to the scenario requirement".into());
            }
            let mut current: Vec<String> = scenario
                .get("cases")
                .into_iter()
                .flat_map(|v| v.split(','))
                .filter(|v| !v.is_empty())
                .map(str::to_owned)
                .collect();
            current.extend(added.into_iter().map(|(id, _)| id.to_string()));
            let list = current.join(",");
            if list.len() > 4096 {
                return Err("Scenario case list is too long".into());
            }
            scenario.insert("cases".into(), list);
        }
        Ok(())
    }
}
