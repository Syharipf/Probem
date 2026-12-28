use super::{field, model::*, now, Result, V};
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};
use uuid::Uuid;

#[derive(Clone, Copy, PartialEq, Deserialize, Serialize)]
pub(super) enum RunStatus {
    Open,
    Paused,
    Completed,
}

#[derive(Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct Assignment {
    pub case_id: usize,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub tester: Option<String>,
}

#[derive(Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct TestRun {
    pub id: String,
    pub title: String,
    pub build: String,
    pub revision: u64,
    pub status: RunStatus,
    pub created_at: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub completed_at: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub retry_of: Option<String>,
    pub assignments: Vec<Assignment>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub drafts: Vec<RunDraft>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub summary: Vec<RunCaseSummary>,
}

#[derive(Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct RunCaseSummary {
    case_id: usize,
    outcome: String,
}

#[derive(Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct RunDraft {
    pub case_id: usize,
    pub case_version: u32,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub dataset_id: Option<String>,
    pub steps: Vec<StepResult>,
    pub updated_at: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub evidence: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub status: Option<Status>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub outcome_reason: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub environment_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub device_id: Option<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub attachments: Vec<String>,
}

#[derive(Clone, Deserialize, Serialize)]
pub(super) struct StepResult {
    pub index: usize,
    pub status: Status,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub note: Option<String>,
}

#[derive(Default, Deserialize, Serialize)]
#[serde(default, rename_all = "camelCase")]
pub(super) struct DefectDetail {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub priority: Option<String>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub case_ids: Vec<usize>,
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub known_issue: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub workaround: Option<String>,
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub found_in_production: bool,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub history: Vec<DefectEvent>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub failure_target: Option<DefectTarget>,
}

#[derive(Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct DefectTarget {
    #[serde(skip_serializing_if = "Option::is_none")]
    dataset_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    device_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    environment_id: Option<String>,
}

impl DefectTarget {
    pub(super) fn from_attempt(attempt: &Attempt) -> Option<Self> {
        let target = Self {
            dataset_id: attempt.dataset_id.clone(),
            device_id: attempt.device_id.clone(),
            environment_id: attempt.environment_id().map(str::to_owned),
        };
        (target.dataset_id.is_some()
            || target.device_id.is_some()
            || target.environment_id.is_some())
        .then_some(target)
    }

    pub(super) fn matches(&self, attempt: &Attempt) -> bool {
        self.dataset_id == attempt.dataset_id
            && self.device_id == attempt.device_id
            && self.environment_id.as_deref() == attempt.environment_id()
    }
}

#[derive(Deserialize, Serialize)]
pub(super) struct DefectEvent {
    at: String,
    status: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    attempt: Option<usize>,
}

impl Defect {
    pub(super) fn add_event(&mut self, attempt: Option<usize>) {
        let status = match self.status {
            DefectStatus::Open => "open",
            DefectStatus::Triaged => "triaged",
            DefectStatus::Fixing => "fixing",
            DefectStatus::ReadyForRetest => "ready-for-retest",
            DefectStatus::Closed => "closed",
            DefectStatus::Reopened => "reopened",
        };
        self.detail.history.push(DefectEvent {
            at: now(),
            status: status.into(),
            attempt,
        });
    }
}

pub(super) fn optional_text(data: &V, key: &str, max: usize) -> Result<Option<String>> {
    let Some(value) = data.get(key).filter(|value| !value.is_null()) else {
        return Ok(None);
    };
    let text = value.as_str().ok_or(format!("Invalid {key}"))?.trim();
    if text.len() > max || text.contains('\0') {
        return Err(format!("Invalid {key}"));
    }
    Ok((!text.is_empty()).then(|| text.to_owned()))
}

fn valid_level(value: &str) -> bool {
    matches!(value, "Critical" | "High" | "Medium" | "Low")
}

pub(super) fn defect_severity(data: &V) -> Result<Option<String>> {
    let severity = optional_text(data, "severity", 32)?;
    if severity.as_deref().is_some_and(|value| !valid_level(value)) {
        return Err("Invalid severity".into());
    }
    Ok(severity)
}

pub(super) fn defect_assignee(data: &V) -> Result<Option<String>> {
    let Some(value) = data.get("assigneeId") else {
        return Ok(None);
    };
    if value.is_null() || value.as_str().is_some_and(|id| id.trim().is_empty()) {
        return Ok(None);
    }
    let id = value.as_str().ok_or("Invalid defect assignee")?;
    if id.len() > 128 || id.chars().any(char::is_control) || id.trim() != id {
        return Err("Invalid defect assignee".into());
    }
    Ok(Some(id.to_owned()))
}

impl Attempt {
    pub(super) fn environment_id(&self) -> Option<&str> {
        self.environment.as_ref()?.get("id")?.as_str()
    }
}

impl State {
    fn run_index(&self, data: &V, key: &str) -> Result<usize> {
        let id = field(data, key)?;
        Uuid::parse_str(id).map_err(|_| "Invalid test run ID")?;
        self.test_runs
            .iter()
            .position(|run| run.id == id)
            .ok_or("Unknown test run".into())
    }

    fn active_run(&self, index: usize) -> Result<&TestRun> {
        let run = &self.test_runs[index];
        if run.revision != self.revision
            || run.build != self.build
            || run.status == RunStatus::Completed
        {
            return Err("Choose a current, unfinished test run for this build".into());
        }
        Ok(run)
    }

    fn assignments(&self, value: &V) -> Result<Vec<Assignment>> {
        let mut out =
            Vec::<Assignment>::deserialize(value).map_err(|_| "Invalid test run assignments")?;
        if out.is_empty() || out.len() > 200 {
            return Err("Select 1–200 test cases".into());
        }
        let mut ids = HashSet::new();
        for assignment in &mut out {
            if !ids.insert(assignment.case_id)
                || !self.cases.iter().any(|test| test.id == assignment.case_id)
            {
                return Err("Select distinct existing test cases".into());
            }
            if let Some(tester) = &mut assignment.tester {
                *tester = tester.trim().to_owned();
                if tester.len() > 256 || tester.chars().any(char::is_control) {
                    return Err("Use tester names of at most 256 bytes".into());
                }
                if tester.is_empty() {
                    assignment.tester = None;
                }
            }
        }
        Ok(out)
    }

    pub(super) fn create_test_run(&mut self, data: &V) -> Result<()> {
        let title = field(data, "title")?.to_owned();
        if title.len() > 256 || title.chars().any(char::is_control) {
            return Err("Use a test run title of at most 256 bytes".into());
        }
        if self.build.trim().is_empty() {
            return Err("Set the target build in Planning to create a run".into());
        }
        if self.test_runs.len() >= 200 {
            return Err("This project already contains 200 test runs".into());
        }
        let (assigned, retry_of) = if data.get("retryOf").is_some() {
            let original = &self.test_runs[self.run_index(data, "retryOf")?];
            if original.revision != self.revision || original.build != self.build {
                return Err("Rerun issues from the current build and revision".into());
            }
            let issues = original
                .assignments
                .iter()
                .filter(|row| {
                    let Some(test) = self.cases.iter().find(|test| test.id == row.case_id) else {
                        return false;
                    };
                    let mut seen = HashSet::new();
                    self.attempts
                        .iter()
                        .rev()
                        .filter(|attempt| {
                            attempt.case == test.id
                                && attempt.run_id.as_ref() == Some(&original.id)
                                && attempt.matches_case(test)
                                && seen.insert((
                                    attempt.dataset_id.as_ref(),
                                    attempt.device_id.as_ref(),
                                    attempt.environment_id(),
                                ))
                        })
                        .any(|attempt| matches!(attempt.status, Status::Fail | Status::Blocked))
                })
                .cloned()
                .collect::<Vec<_>>();
            if issues.is_empty() {
                return Err("No failed or blocked cases to rerun".into());
            }
            (issues, Some(original.id.clone()))
        } else {
            (self.assignments(&data["assignments"])?, None)
        };
        self.test_runs.push(TestRun {
            id: Uuid::new_v4().to_string(),
            title,
            build: self.build.clone(),
            revision: self.revision,
            status: RunStatus::Open,
            created_at: now(),
            completed_at: None,
            retry_of,
            assignments: assigned,
            drafts: Vec::new(),
            summary: Vec::new(),
        });
        Ok(())
    }

    pub(super) fn update_test_run(&mut self, data: &V) -> Result<()> {
        let index = self.run_index(data, "runId")?;
        self.active_run(index)?;
        let new_assignments = data
            .get("assignments")
            .map(|rows| self.assignments(rows))
            .transpose()?;
        let run = &mut self.test_runs[index];
        if let Some(new_assignments) = new_assignments {
            if run.assignments.iter().any(|old| {
                !new_assignments
                    .iter()
                    .any(|next| next.case_id == old.case_id)
                    && (run.drafts.iter().any(|draft| draft.case_id == old.case_id)
                        || self
                            .attempts
                            .iter()
                            .any(|a| a.case == old.case_id && a.run_id.as_ref() == Some(&run.id)))
            }) {
                return Err("Keep assigned cases that have drafts or recorded results".into());
            }
            run.assignments = new_assignments;
        }
        if let Some(status) = data.get("status") {
            let status = RunStatus::deserialize(status).map_err(|_| "Invalid test run status")?;
            if status == RunStatus::Completed && !run.drafts.is_empty() {
                return Err(
                    "Record or discard the saved case drafts before completing this run".into(),
                );
            }
            run.status = status;
            if status == RunStatus::Completed {
                run.completed_at = Some(now());
                run.summary = summarize_run(run, &self.attempts, &self.cases);
            }
        }
        Ok(())
    }

    fn step_results(&self, data: &V, case: &Case) -> Result<Vec<StepResult>> {
        let Some(value) = data.get("steps") else {
            return Ok(Vec::new());
        };
        let mut steps =
            Vec::<StepResult>::deserialize(value).map_err(|_| "Invalid step results")?;
        // Central procedures and legacy catalog procedures use one action per line.
        let procedure = if case.details.steps.is_empty() && case.details.version.is_none() {
            self.catalog
                .get("caseDetails")
                .and_then(|rows| {
                    rows.iter()
                        .find(|row| row.get("id").is_some_and(|id| id == &case.id.to_string()))
                })
                .and_then(|row| row.get("notes"))
                .map_or("", String::as_str)
        } else {
            &case.details.steps
        };
        let count = procedure
            .lines()
            .filter(|line| !line.trim().is_empty())
            .count();
        let mut ids = HashSet::new();
        if steps.len() > 100
            || steps.iter().any(|step| {
                step.index >= count
                    || !ids.insert(step.index)
                    || step.status == Status::Unknown
                    || step
                        .note
                        .as_ref()
                        .is_some_and(|note| note.len() > 1024 || note.contains('\0'))
            })
        {
            return Err("Use distinct existing step indices and valid results".into());
        }
        for step in &mut steps {
            step.note = step
                .note
                .take()
                .map(|note| super::evidence::safe_text(&note));
        }
        steps.sort_unstable_by_key(|step| step.index);
        Ok(steps)
    }

    fn run_case(&self, data: &V) -> Result<&Case> {
        self.cases
            .iter()
            .find(|case| data["case"] == case.id)
            .ok_or("Unknown test case".into())
    }

    fn dataset_id(&self, data: &V, case: &Case) -> Result<Option<String>> {
        let dataset_id = optional_text(data, "datasetId", 256)?;
        if dataset_id
            .as_ref()
            .is_some_and(|id| !case.details.dataset_ids.contains(id))
            || (dataset_id.is_none() && !case.details.dataset_ids.is_empty())
        {
            return Err("Choose a linked test data set".into());
        }
        Ok(dataset_id)
    }

    pub(super) fn save_test_run_draft(&mut self, data: &V) -> Result<()> {
        let index = self.run_index(data, "runId")?;
        let run = self.active_run(index)?;
        let test = self.run_case(data)?;
        if !run.assignments.iter().any(|a| a.case_id == test.id) {
            return Err("Select a test case assigned to this run".into());
        }
        let case_id = test.id;
        let case_version = test.version();
        if data.get("caseVersion").is_some() && data["caseVersion"] != case_version {
            return Err(
                "The case procedure changed. Review the updated case before saving the draft"
                    .into(),
            );
        }
        let dataset_id = self.dataset_id(data, test)?;
        let steps = self.step_results(data, test)?;
        let evidence =
            optional_text(data, "evidence", 4096)?.map(|value| super::evidence::safe_text(&value));
        let outcome_reason = optional_text(data, "outcomeReason", 1024)?
            .map(|value| super::evidence::safe_text(&value));
        let status = data
            .get("status")
            .map(|value| {
                Status::deserialize(value)
                    .ok()
                    .filter(|value| *value != Status::Unknown)
                    .ok_or("Invalid draft outcome")
            })
            .transpose()?;
        self.environment_snapshot(data)?;
        let environment_id = optional_text(data, "environmentId", 256)?;
        let device_id = optional_text(data, "deviceId", 256)?;
        let attachments = data
            .get("attachments")
            .map(super::requirements::attachments)
            .transpose()?
            .unwrap_or_default();
        let run = &mut self.test_runs[index];
        run.drafts
            .retain(|draft| draft.case_id != case_id || draft.dataset_id != dataset_id);
        if !steps.is_empty()
            || evidence.is_some()
            || outcome_reason.is_some()
            || status.is_some()
            || environment_id.is_some()
            || device_id.is_some()
            || !attachments.is_empty()
        {
            if run.drafts.len() >= 200 {
                return Err("Record or discard a draft before adding more".into());
            }
            run.drafts.push(RunDraft {
                case_id,
                case_version,
                dataset_id,
                steps,
                updated_at: now(),
                evidence,
                status,
                outcome_reason,
                environment_id,
                device_id,
                attachments,
            });
        }
        Ok(())
    }

    pub(super) fn validate_run_record(&self, data: &V) -> Result<()> {
        let case = self.run_case(data)?;
        if data.get("runId").is_some() {
            let run = self.active_run(self.run_index(data, "runId")?)?;
            if run.status != RunStatus::Open
                || !run.assignments.iter().any(|a| a.case_id == case.id)
            {
                return Err("Resume the test run and choose one of its assigned cases".into());
            }
        }
        let reason = optional_text(data, "outcomeReason", 1024)?;
        if matches!(data["status"].as_str(), Some("blocked" | "skipped")) && reason.is_none() {
            return Err("Explain why this case is blocked or skipped".into());
        }
        if data.get("caseVersion").is_some() && data["caseVersion"] != case.version() {
            return Err(
                "The case procedure changed. Review the updated case before recording".into(),
            );
        }
        let steps = self.step_results(data, case)?;
        let expected = [Status::Fail, Status::Blocked, Status::Skipped]
            .into_iter()
            .find(|status| steps.iter().any(|step| step.status == *status));
        if let Some(expected) = expected {
            if Status::deserialize(&data["status"]).ok() != Some(expected) {
                return Err("Case outcome must reflect the failed, blocked or skipped step".into());
            }
        }
        Ok(())
    }

    pub(super) fn validate_import_run(&self, data: &V, case: usize) -> Result<Option<String>> {
        if data.get("runId").is_none() {
            return Ok(None);
        }
        let run = self.active_run(self.run_index(data, "runId")?)?;
        if run.status != RunStatus::Open || !run.assignments.iter().any(|row| row.case_id == case) {
            return Err(
                "Resume the test run and include every imported case in its assignments".into(),
            );
        }
        Ok(Some(run.id.clone()))
    }

    pub(super) fn finish_run_record(&mut self, data: &V) -> Result<()> {
        let case = self.run_case(data)?;
        let steps = self.step_results(data, case)?;
        let case_id = case.id;
        let reason = optional_text(data, "outcomeReason", 1024)?;
        let run_id = data
            .get("runId")
            .map(|_| field(data, "runId").map(str::to_owned))
            .transpose()?;
        let attempt = self.attempts.last_mut().ok_or("Missing result")?;
        let dataset = attempt.dataset_id.clone();
        attempt.run_id = run_id.clone();
        attempt.steps = steps;
        attempt.outcome_reason = reason.map(|reason| super::evidence::safe_text(&reason));
        if let Some(run_id) = run_id {
            if let Some(run) = self.test_runs.iter_mut().find(|run| run.id == run_id) {
                run.drafts
                    .retain(|draft| draft.case_id != case_id || draft.dataset_id != dataset);
            }
        }
        Ok(())
    }

    pub(super) fn archive_test_runs(&mut self) {
        for run in &mut self.test_runs {
            if run.revision == self.revision && run.summary.is_empty() {
                run.summary = summarize_run(run, &self.attempts, &self.cases);
            }
        }
    }

    pub(super) fn defect_detail(
        &self,
        data: &V,
        primary: usize,
        previous: Option<&DefectDetail>,
    ) -> Result<DefectDetail> {
        let priority = if data.get("priority").is_some() {
            let priority = optional_text(data, "priority", 32)?;
            if priority.as_deref().is_some_and(|value| !valid_level(value)) {
                return Err("Invalid defect priority".into());
            }
            priority
        } else {
            previous.and_then(|d| d.priority.clone())
        };
        let case_ids = if let Some(value) = data.get("caseIds") {
            let ids = Vec::<usize>::deserialize(value).map_err(|_| "Invalid defect case links")?;
            if ids.len() > 50
                || ids.iter().collect::<HashSet<_>>().len() != ids.len()
                || ids
                    .iter()
                    .any(|id| *id == primary || !self.cases.iter().any(|test| test.id == *id))
            {
                return Err("Choose distinct existing linked test cases".into());
            }
            ids
        } else {
            previous.map_or_else(Vec::new, |d| d.case_ids.clone())
        };
        let flag = |key: &str, old: bool| match data.get(key) {
            Some(value) => value.as_bool().ok_or_else(|| format!("Invalid {key}")),
            None => Ok(old),
        };
        let known_issue = flag("knownIssue", previous.is_some_and(|d| d.known_issue))?;
        let found_in_production = flag(
            "foundInProduction",
            previous.is_some_and(|d| d.found_in_production),
        )?;
        let workaround = if data.get("workaround").is_some() {
            optional_text(data, "workaround", 4096)?
        } else {
            previous.and_then(|d| d.workaround.clone())
        };
        Ok(DefectDetail {
            priority,
            case_ids,
            known_issue,
            workaround,
            found_in_production,
            history: Vec::new(),
            failure_target: previous.and_then(|detail| detail.failure_target.clone()),
        })
    }

    pub(super) fn update_defect_detail(&mut self, data: &V) -> Result<()> {
        let index = self
            .defects
            .iter()
            .position(|d| data["id"] == d.id)
            .ok_or("Unknown defect")?;
        let defect = &self.defects[index];
        let mut details = self.defect_detail(data, defect.case, Some(&defect.detail))?;
        let severity = data
            .get("severity")
            .map(|_| defect_severity(data))
            .transpose()?;
        let owner = data
            .get("owner")
            .map(|_| optional_text(data, "owner", 4096))
            .transpose()?;
        let assignee_id = data
            .get("assigneeId")
            .map(|_| defect_assignee(data))
            .transpose()?;
        let defect = &mut self.defects[index];
        if let Some(severity) = severity {
            defect.severity = severity;
        }
        if let Some(owner) = owner {
            defect.owner = owner;
        }
        if let Some(assignee_id) = assignee_id {
            defect.assignee_id = assignee_id;
        }
        details.history = std::mem::take(&mut defect.detail.history);
        defect.detail = details;
        Ok(())
    }
}

fn summarize_run(run: &TestRun, attempts: &[Attempt], cases: &[Case]) -> Vec<RunCaseSummary> {
    let cases = cases
        .iter()
        .map(|test| (test.id, test))
        .collect::<HashMap<_, _>>();
    let mut latest = HashMap::<_, HashMap<_, _>>::new();
    for attempt in attempts {
        if attempt.run_id.as_deref() == Some(run.id.as_str())
            && attempt.build == run.build
            && cases
                .get(&attempt.case)
                .is_some_and(|test| attempt.matches_case(test))
        {
            latest
                .entry((attempt.case, attempt.dataset_id.as_deref()))
                .or_default()
                .insert(
                    (attempt.environment_id(), attempt.device_id.as_deref()),
                    attempt.status,
                );
        }
    }
    run.assignments
        .iter()
        .map(|assignment| {
            let case_id = assignment.case_id;
            let expected = cases
                .get(&case_id)
                .map_or(&[][..], |test| test.details.dataset_ids.as_slice());
            let datasets = if expected.is_empty() {
                vec![None]
            } else {
                expected.iter().map(|id| Some(id.as_str())).collect()
            };
            let results: Vec<_> = datasets
                .iter()
                .flat_map(|dataset| {
                    latest.get(&(case_id, *dataset)).map_or_else(
                        || vec![None],
                        |targets| targets.values().map(Some).collect(),
                    )
                })
                .collect();
            let outcome = if results.contains(&Some(&Status::Fail)) {
                "fail"
            } else if results.contains(&Some(&Status::Blocked)) {
                "blocked"
            } else if results.iter().all(Option::is_none) {
                "not run"
            } else if results.iter().any(Option::is_none) {
                "partial"
            } else if results.iter().all(|status| *status == Some(&Status::Pass)) {
                "pass"
            } else if results.contains(&Some(&Status::Skipped)) {
                "skipped"
            } else {
                "partial"
            };
            RunCaseSummary {
                case_id,
                outcome: outcome.into(),
            }
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn baseline() -> State {
        State {
            revision: 1,
            personal: true,
            build: "qa-build".into(),
            ready: true,
            cases: vec![Case {
                id: 1,
                req: 1,
                title: "Validate login".into(),
                expected: "Validation appears".into(),
                key: "validation".into(),
                gate: Gate::Mandatory,
                details: CaseDetails {
                    steps: "Open form\nSelect submit".into(),
                    ..Default::default()
                },
                needs_retest: false,
            }],
            ..Default::default()
        }
    }

    #[test]
    fn test_runs_resume_reject_missing_reasons_and_keep_recorded_outcomes() {
        let mut state = baseline();
        state
            .create_test_run(
                &json!({ "title": "Smoke", "assignments": [{ "caseId": 1, "tester": "QA" }] }),
            )
            .unwrap();
        let run = state.test_runs[0].id.clone();
        state
            .save_test_run_draft(
                &json!({ "runId": run, "case": 1, "steps": [{ "index": 0, "status": "pass" }] }),
            )
            .unwrap();
        assert!(state
            .update_test_run(&json!({ "runId": run, "status": "Completed" }))
            .is_err());
        state
            .update_test_run(&json!({ "runId": run, "status": "Paused" }))
            .unwrap();
        let mut result = json!({ "runId": run, "case": 1, "caseVersion": 1, "status": "blocked", "steps": [{ "index": 1, "status": "blocked" }], "evidence": "Waiting for data", "outcomeReason": "Test data missing" });
        assert!(state.record_result(&result, Source::Manual).is_err());
        assert_eq!(state.test_runs[0].drafts.len(), 1);
        state
            .update_test_run(&json!({ "runId": run, "status": "Open" }))
            .unwrap();
        result.as_object_mut().unwrap().remove("outcomeReason");
        assert!(state.record_result(&result, Source::Manual).is_err());
        result["outcomeReason"] = json!("Test data missing");
        state.record_result(&result, Source::Manual).unwrap();
        assert!(state.test_runs[0].drafts.is_empty());
        state
            .update_test_run(&json!({ "runId": run, "status": "Completed" }))
            .unwrap();
        assert_eq!(state.test_runs[0].summary[0].outcome, "blocked");
        assert!(state.record_result(&result, Source::Manual).is_err());
        state
            .create_test_run(&json!({ "title": "Retry issues", "retryOf": run }))
            .unwrap();
        assert_eq!(state.test_runs[1].assignments[0].case_id, 1);
    }

    #[test]
    fn defect_retest_must_match_the_reported_environment() {
        use super::super::execution::AttemptTarget;
        let mut state = baseline();
        for (environment, status) in [("production", Status::Fail), ("staging", Status::Pass)] {
            state
                .record(
                    1,
                    status,
                    Source::Manual,
                    None,
                    "Observed".into(),
                    (vec![], None),
                    AttemptTarget {
                        environment: Some(json!({ "id": environment })),
                        ..Default::default()
                    },
                )
                .unwrap();
        }
        state
            .open_defect(
                &json!({ "attempt": 1, "title": "Missing validation", "priority": "High" }),
            )
            .unwrap();
        for _ in 0..3 {
            state.transition(&json!({ "id": 1 })).unwrap();
        }
        state
            .update_defect_detail(&json!({ "id": 1, "priority": "Low", "knownIssue": true }))
            .unwrap();
        for (environment, expected) in [
            ("staging", DefectStatus::ReadyForRetest),
            ("production", DefectStatus::Closed),
        ] {
            state
                .record(
                    1,
                    Status::Pass,
                    Source::Manual,
                    None,
                    "Observed".into(),
                    (vec![], None),
                    AttemptTarget {
                        environment: Some(json!({ "id": environment })),
                        ..Default::default()
                    },
                )
                .unwrap();
            assert!(state.defects[0].status == expected);
        }
        assert_eq!(state.defects[0].detail.priority.as_deref(), Some("Low"));
        assert_eq!(state.defects[0].detail.history.len(), 5);
    }
}
