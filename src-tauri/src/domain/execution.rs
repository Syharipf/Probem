use super::{field, model::*, now, Result, V};
use chrono::{DateTime, Utc};
use serde::Deserialize;

#[derive(Debug, serde::Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct K6Summary {
    pub requests: u64,
    pub p95_ms: f64,
    pub failure_rate: f64,
    pub thresholds_passed: bool,
}

#[derive(Debug)]
pub struct ImportedAttempt {
    pub key: String,
    pub status: String,
    pub evidence: String,
    pub samples: Vec<u64>,
    pub k6: Option<K6Summary>,
    pub duration_ms: Option<u64>,
}

#[derive(Default)]
pub(super) struct AttemptTarget {
    pub dataset_id: Option<String>,
    pub duration_ms: Option<u64>,
    pub environment: Option<V>,
    pub device_id: Option<String>,
}

impl State {
    pub(super) fn save_http_request(&mut self, data: &V) -> Result<()> {
        let test = self.cases.iter().find(|case| data["case"] == case.id && !case.performance())
            .ok_or("Choose a non-performance test case")?;
        if data["delete"] == true {
            self.http_requests.remove(&test.id);
            return Ok(());
        }
        let endpoint = field(data, "endpointId")?;
        if !self.catalog.get("endpoints").into_iter().flatten().any(|row| row.get("id").is_some_and(|id| id == endpoint)) {
            return Err("Choose a saved endpoint".into());
        }
        if !matches!(data["method"].as_str(), Some("GET"|"HEAD"|"POST"|"PUT"|"PATCH"|"DELETE")) ||
            !data["expected"].as_u64().is_some_and(|status| (200..=599).contains(&status)) ||
            !data.get("maxMs").is_none_or(|v| v.as_u64().is_some_and(|ms| (1..=10000).contains(&ms))) {
            return Err("Check the method, expected status and response time".into());
        }
        self.http_requests.insert(test.id, serde_json::json!({"endpointId":endpoint,"method":data["method"],
            "expected":data["expected"],"maxMs":data["maxMs"]}));
        Ok(())
    }

    pub fn require_ready(&self) -> Result<()> {
        if (!self.personal && !self.approved) || !(self.ready || self.readiness_override_active()) {
            return Err("Complete readiness first".into());
        }
        Ok(())
    }

    fn latest(&self, case: usize) -> Option<&Attempt> {
        self.attempts.iter().rev().find(|a| a.case == case)
    }

    pub(super) fn require_execution(&self) -> Result<()> {
        if self.execution_suspended() {
            return Err(
                "Testing is suspended. Review the Planning suspend and resume criteria.".into(),
            );
        }
        Ok(())
    }

    pub(super) fn record(
        &mut self,
        case: usize,
        status: Status,
        source: Source,
        category: Option<String>,
        evidence: String,
        measurements: (Vec<u64>, Option<K6Summary>),
        target: AttemptTarget,
    ) -> Result<()> {
        let AttemptTarget {
            dataset_id,
            duration_ms,
            environment,
            device_id,
        } = target;
        let target = self
            .cases
            .iter()
            .position(|c| c.id == case)
            .ok_or("Unknown case")?;
        let test = &self.cases[target];
        if !test.ready() {
            return Err("Approve this test case before execution".into());
        }
        if duration_ms.is_some_and(|n| n > 86_400_000) {
            return Err("Invalid execution duration".into());
        }
        let eligible = self
            .catalog
            .get("datasets")
            .into_iter()
            .flatten()
            .filter(|row| {
                row.get("status")
                    .is_some_and(|s| matches!(s.as_str(), "Ready" | "Used"))
            });
        if dataset_id.as_ref().is_some_and(|dataset| {
            !test.details.dataset_ids.contains(dataset)
                || !eligible.clone().any(|r| r.get("id") == Some(dataset))
        }) || dataset_id.is_none() && !test.details.dataset_ids.is_empty()
        {
            return Err("Choose a linked Ready or Used dataset".into());
        }
        let id = self.attempts.len() + 1;
        let attempt = Attempt {
            build: self.build.clone(),
            case_version: Some(test.version()),
            dataset_id: dataset_id.clone(),
            duration_ms,
            run_id: None,
            import_receipt: None,
            report_job: None,
            outcome_reason: None,
            steps: vec![],
            corrections: vec![],
            attachments: vec![],
            id,
            case,
            status,
            source,
            category,
            evidence: super::evidence::safe_text(&evidence),
            samples: measurements.0,
            k6: measurements.1,
            at: now(),
            retry_of: self
                .attempts
                .iter()
                .rev()
                .find(|a| {
                    a.case == case
                        && a.dataset_id == dataset_id
                        && a.device_id == device_id
                        && a.environment_id()
                            == environment.as_ref().and_then(|entry| entry["id"].as_str())
                        && a.matches_build(&self.build)
                        && a.matches_case(test)
                })
                .map(|a| a.id),
            environment,
            device_id,
        };
        attempt.validate(test.performance())?;
        for defect in self.defects.iter_mut().filter(|d| {
            d.case == case
                && d.status == DefectStatus::ReadyForRetest
                && d.detail.failure_target.as_ref().map_or_else(
                    || {
                        test.details.dataset_ids.is_empty()
                            || (d.revision.is_none_or(|revision| revision == self.revision)
                                && self
                                    .attempts
                                    .iter()
                                    .any(|a| a.id == d.attempt && a.dataset_id == dataset_id))
                    },
                    |target| target.matches(&attempt),
                )
        }) {
            defect.status = if status == Status::Pass {
                DefectStatus::Closed
            } else {
                DefectStatus::Reopened
            };
            defect.retest = Some(id);
            defect.add_event(Some(id));
        }
        if matches!(status, Status::Pass | Status::Fail) {
            self.cases[target].needs_retest = false;
        }
        self.attempts.push(attempt);
        Ok(())
    }

    pub fn import(&mut self, format: &str, items: Vec<ImportedAttempt>, context: &V) -> Result<()> {
        self.require_ready()?;
        self.require_execution()?;
        let source = match format {
            "pw" => Source::Pw,
            "junit" => Source::Junit,
            "csv" => Source::Csv,
            "jtl" => Source::Jtl,
            "cypress" => Source::Cypress,
            "selenium" => Source::Selenium,
            "newman" => Source::Newman,
            "k6" => Source::K6,
            "lighthouse" => Source::Lighthouse,
            "axe" => Source::Axe,
            "zap" => Source::Zap,
            _ => return Err("Unsupported adapter".into()),
        };
        if items.is_empty() {
            return Err("Empty report".into());
        }
        let (environment, device_id) = self.environment_snapshot(context)?;
        for item in items {
            let mapped = self.cases.iter().find(|case| case.key == item.key);
            let (key, dataset) = if mapped.is_some() {
                (item.key.as_str(), None)
            } else {
                item.key
                    .rsplit_once("::")
                    .map(|(key, id)| (key, Some(id.to_owned())))
                    .unwrap_or((&item.key, None))
            };
            let case = self.cases.iter().find(|c| c.key == key).ok_or_else(|| {
                format!(
                    "Unmapped case key: {}",
                    item.key.chars().take(180).collect::<String>()
                )
            })?;
            let case_id = case.id;
            let run_id = self.validate_import_run(context, case_id)?;
            let status = Status::deserialize(V::String(item.status))
                .map_err(|_| "Invalid imported status")?;
            self.record(
                case_id,
                status,
                source,
                None,
                item.evidence,
                (item.samples, item.k6),
                AttemptTarget {
                    dataset_id: dataset.clone(),
                    duration_ms: item.duration_ms,
                    environment: environment.clone(),
                    device_id: device_id.clone(),
                },
            )?;
            if let Some(run_id) = run_id {
                self.attempts
                    .last_mut()
                    .ok_or("Missing imported result")?
                    .run_id = Some(run_id.clone());
                if let Some(run) = self.test_runs.iter_mut().find(|row| row.id == run_id) {
                    run.drafts
                        .retain(|draft| draft.case_id != case_id || draft.dataset_id != dataset);
                }
            }
        }
        Ok(())
    }

    pub fn open_defect(&mut self, data: &V) -> Result<()> {
        let attempt = self
            .attempts
            .iter()
            .find(|a| data["attempt"] == a.id)
            .ok_or("Unknown attempt")?;
        if attempt.status != Status::Fail
            || self
                .attempts
                .iter()
                .rev()
                .find(|other| {
                    other.case == attempt.case
                        && other.dataset_id == attempt.dataset_id
                        && other.device_id == attempt.device_id
                        && other.environment_id() == attempt.environment_id()
                })
                .map(|a| a.id)
                != Some(attempt.id)
        {
            return Err("Select the latest failed attempt".into());
        }
        let severity = super::test_runs::defect_severity(data)?;
        let owner = super::test_runs::optional_text(data, "owner", 4096)?;
        let assignee_id = super::test_runs::defect_assignee(data)?;
        let mut detail = self.defect_detail(data, attempt.case, None)?;
        detail.failure_target = super::test_runs::DefectTarget::from_attempt(attempt);
        let mut defect = Defect {
            attachments: data
                .get("attachments")
                .map(super::requirements::attachments)
                .transpose()?
                .unwrap_or_default(),
            reproduction: data
                .get("reproduction")
                .map(|_| field(data, "reproduction").map(str::to_owned))
                .transpose()?,
            created_at: Some(now()),
            severity,
            owner,
            assignee_id,
            id: self.defects.len() + 1,
            case: attempt.case,
            attempt: attempt.id,
            title: field(data, "title")?.into(),
            status: DefectStatus::Open,
            revision: None,
            retest: None,
            detail,
        };
        defect.add_event(Some(attempt.id));
        self.defects.push(defect);
        Ok(())
    }

    pub fn transition(&mut self, data: &V) -> Result<()> {
        use DefectStatus::*;
        let defect = self
            .defects
            .iter_mut()
            .find(|d| data["id"] == d.id)
            .ok_or("Unknown defect")?;
        defect.status = match defect.status {
            Open | Reopened => Triaged,
            Triaged => Fixing,
            Fixing => ReadyForRetest,
            ReadyForRetest | Closed => return Err("Retest required".into()),
        };
        defect.add_event(None);
        Ok(())
    }

    pub fn waive(&mut self, data: &V) -> Result<()> {
        let case = self
            .cases
            .iter()
            .find(|c| data["case"] == c.id)
            .ok_or("Unknown case")?;
        let attempt = self
            .latest(case.id)
            .filter(|a| {
                !case.needs_retest
                    && case.performance()
                    && case.release_role() == Gate::Mandatory
                    && a.status == Status::Fail
                    && a.matches_build(&self.build)
                    && a.matches_case(case)
                    && a.validate(case.performance()).is_ok()
            })
            .ok_or("Only a failed latency gate can be waived")?;
        let expires =
            DateTime::parse_from_rfc3339(field(data, "expires")?).map_err(|_| "Invalid expiry")?;
        if expires <= Utc::now() {
            return Err("Waiver expired".into());
        }
        self.waivers.push(Waiver {
            case: case.id,
            attempt: attempt.id,
            expires: expires.to_rfc3339(),
            reason: field(data, "reason")?.into(),
            at: now(),
        });
        Ok(())
    }
}
