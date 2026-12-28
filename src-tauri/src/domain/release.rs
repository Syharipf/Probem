use super::{closure::ClosureCheck, model::*, Result, V};
use chrono::{DateTime, NaiveDate, Utc};
use serde::Serialize;
use std::collections::{BTreeMap, HashMap, HashSet};

#[derive(Clone, Copy, PartialEq, Serialize)]
pub(super) enum Decision {
    Go,
    Conditional,
    #[serde(rename = "No-go")]
    NoGo,
}

#[derive(Default, Serialize)]
pub(super) struct Metrics {
    pub mapped: usize,
    pub total: usize,
    pub planned: usize,
    pub conclusive: usize,
    pub passes: usize,
    pub retries: usize,
}

type CriterionRow = BTreeMap<String, String>;

fn value<'a>(row: &'a CriterionRow, key: &str) -> &'a str {
    row.get(key).map_or("", String::as_str).trim()
}

fn waiver_valid(row: &CriterionRow, at: DateTime<Utc>) -> bool {
    !value(row, "waiverReason").is_empty()
        && !value(row, "waiverBy").is_empty()
        && NaiveDate::parse_from_str(value(row, "waiverUntil"), "%Y-%m-%d")
            .is_ok_and(|date| date >= at.date_naive())
}

pub(super) fn validate_criterion(row: &CriterionRow, old: Option<&CriterionRow>) -> Result<()> {
    let metric = value(row, "metric");
    if !matches!(metric, "" | "Manual") {
        let maximum = match metric {
            "Requirement coverage (%)" | "Executed cases (%)" => 100.,
            "Open critical defects" => 1_000_000.,
            "Build readiness" => 1.,
            _ => return Err("Unknown automatic criterion metric".into()),
        };
        if !value(row, "threshold").parse::<f64>().is_ok_and(|n| {
            n.is_finite()
                && n >= 0.
                && n <= maximum
                && (metric != "Build readiness" && metric != "Open critical defects"
                    || n.fract() == 0.)
        }) {
            return Err("Enter a valid measurable threshold".into());
        }
    }
    if value(row, "status") == "Waived" && !waiver_valid(row, Utc::now()) {
        // Keep existing records editable when migrating a legacy or expired waiver.
        let unchanged = old.is_some_and(|before| {
            [
                "status",
                "waiverReason",
                "waiverBy",
                "waiverUntil",
                "evidence",
            ]
            .iter()
            .all(|key| value(before, key) == value(row, key))
        });
        if !unchanged {
            return Err("Waiver requires a reason, approver and expiry today or later".into());
        }
    }
    Ok(())
}

pub(super) fn criteria_review(current: Option<&Vec<CriterionRow>>, data: &V) -> bool {
    if data["section"] != "criteria" {
        return false;
    }
    let Some(current) = current else { return false };
    let Some(incoming) = data["rows"].as_array() else {
        return false;
    };
    if current.len() != incoming.len() {
        return false;
    }
    const REVIEW_FIELDS: &[&str] = &[
        "status",
        "evidence",
        "waiverBy",
        "waiverReason",
        "waiverUntil",
    ];
    current.iter().zip(incoming).all(|(before, after)| {
        let Some(after) = after.as_object() else {
            return false;
        };
        before.keys().chain(after.keys()).all(|key| {
            REVIEW_FIELDS.contains(&key.as_str())
                || value(before, key) == after.get(key).and_then(V::as_str).unwrap_or("").trim()
        })
    })
}

#[derive(Clone, Copy, PartialEq)]
enum CriterionStatus {
    Met,
    NotMet,
    Pending,
    Waived,
}

impl CriterionStatus {
    fn satisfied(self) -> bool {
        matches!(self, Self::Met | Self::Waived)
    }
}

fn criterion_status(
    row: &CriterionRow,
    metrics: &Metrics,
    critical: usize,
    ready: bool,
    at: DateTime<Utc>,
) -> CriterionStatus {
    use CriterionStatus::*;
    if value(row, "status") == "Waived" && waiver_valid(row, at) {
        return Waived;
    }
    let percent =
        |part: usize, total: usize| (total != 0).then(|| part as f64 / total as f64 * 100.);
    let metric = value(row, "metric");
    let actual = match metric {
        "Requirement coverage (%)" => percent(metrics.mapped, metrics.total),
        "Executed cases (%)" => percent(metrics.conclusive, metrics.planned),
        "Open critical defects" => Some(critical as f64),
        "Build readiness" => Some(if ready { 1. } else { 0. }),
        "" | "Manual" => {
            return match value(row, "status") {
                "Met" => Met,
                "Not met" => NotMet,
                // Expired or incomplete waivers must be evaluated again.
                _ => Pending,
            };
        }
        _ => None,
    };
    let (Some(actual), Ok(threshold)) = (actual, value(row, "threshold").parse::<f64>()) else {
        return Pending;
    };
    if !threshold.is_finite() {
        return Pending;
    }
    let at_most = value(row, "operator") == "At most"
        || value(row, "operator").is_empty() && metric == "Open critical defects";
    if if at_most {
        actual <= threshold
    } else {
        actual >= threshold
    } {
        Met
    } else {
        NotMet
    }
}

impl Attempt {
    pub(super) fn matches_build(&self, build: &str) -> bool {
        // Legacy attempts remain visible, but cannot qualify for a specific build.
        build.is_empty() || self.build == build
    }

    pub(super) fn matches_case(&self, test: &Case) -> bool {
        self.case_version.unwrap_or(1) == test.version()
    }

    pub fn validate(&self, performance: bool) -> Result<()> {
        let is_jmeter = matches!(self.source, Source::Csv | Source::Jtl);
        let has_samples = !self.samples.is_empty();
        let is_k6 = self.source == Source::K6;
        if (is_jmeter || is_k6) != performance
            || is_jmeter != has_samples
            || is_k6 != self.k6.is_some()
        {
            return Err(
                "Latency cases require JMeter samples or a k6 summary. Map other results to non-latency cases."
                    .into(),
            );
        }
        if self.evidence.trim().is_empty() || self.evidence.len() > 4096 {
            return Err("Missing or invalid evidence".into());
        }
        if let Some(summary) = &self.k6 {
            if summary.requests == 0
                || !summary.p95_ms.is_finite()
                || summary.p95_ms < 0.0
                || !(0.0..=1.0).contains(&summary.failure_rate)
            {
                return Err("Invalid k6 summary".into());
            }
            if self.status == Status::Pass
                && (summary.requests < 5
                    || summary.p95_ms > 300.0
                    || summary.failure_rate != 0.0
                    || !summary.thresholds_passed)
            {
                return Err("Insufficient k6 evidence to pass the latency gate.".into());
            }
        }
        if is_jmeter && self.status == Status::Pass {
            // A reporter may fail a fast cohort for other reasons, but cannot
            // override a failing or under-sampled nearest-rank latency gate.
            let n = self.samples.len();
            let rank = (n * 95).div_ceil(100);
            if n < 5 || self.samples.iter().filter(|&&ms| ms <= 300).count() < rank {
                return Err("Latency pass requires at least five samples and p95 ≤ 300 ms".into());
            }
        }
        Ok(())
    }
}

impl State {
    pub(super) fn criteria_review(&self, data: &V) -> bool {
        criteria_review(self.planning.get("criteria"), data)
    }
    fn active_requirements(&self) -> impl Iterator<Item = &Requirement> {
        self.requirements.iter().filter(|r| !r.archived)
    }

    fn mapped_count(&self) -> usize {
        let mapped: HashSet<_> = self.cases.iter().map(|case| case.req).collect();
        self.active_requirements()
            .filter(|r| mapped.contains(&r.id))
            .count()
    }

    pub fn has_open_questions(&self) -> bool {
        self.active_requirements().any(|r| {
            !r.details.questions.trim().is_empty()
                || r.details.clarifications.iter().any(|row| {
                    row.content.blocking && row.content.status != ClarificationStatus::Resolved
                })
        })
    }

    pub fn baseline_complete(&self) -> bool {
        !self.plan.trim().is_empty()
            && !self.build.trim().is_empty()
            && self.active_requirements().next().is_some()
            && !self.has_open_questions()
            && self.mapped_count() == self.active_requirements().count()
            && self
                .cases
                .iter()
                .any(|c| c.ready() && c.release_role() == Gate::Mandatory)
    }

    fn critical_defects(&self) -> usize {
        self.defects
            .iter()
            .filter(|defect| {
                defect.status != DefectStatus::Closed
                    && defect.severity.as_deref() == Some("Critical")
            })
            .count()
    }

    pub(super) fn execution_suspended(&self) -> bool {
        if !self
            .planning
            .get("criteria")
            .is_some_and(|rows| rows.iter().any(|row| value(row, "phase") == "Suspend"))
        {
            return false;
        }
        let at = Utc::now();
        let (metrics, _) = self.release(at);
        self.suspended_with_metrics(&metrics, at)
    }

    fn suspended_with_metrics(&self, metrics: &Metrics, at: DateTime<Utc>) -> bool {
        let empty = vec![];
        let criteria = self.planning.get("criteria").unwrap_or(&empty);
        let status = |row: &CriterionRow| {
            criterion_status(row, metrics, self.critical_defects(), self.ready, at)
        };
        let triggered = |row: &CriterionRow| {
            value(row, "phase") == "Suspend" && status(row) == CriterionStatus::Met
        };
        if criteria
            .iter()
            .any(|row| triggered(row) && !matches!(value(row, "metric"), "" | "Manual"))
        {
            return true;
        }
        let trigger = criteria.iter().any(triggered);
        let mut resume = criteria
            .iter()
            .filter(|row| value(row, "phase") == "Resume")
            .peekable();
        trigger && (resume.peek().is_none() || resume.any(|row| !status(row).satisfied()))
    }

    pub fn release(&self, at: DateTime<Utc>) -> (Metrics, Decision) {
        let (metrics, decision, _) = self.release_with_checks(at);
        (metrics, decision)
    }

    pub(super) fn closure_checks(&self, at: DateTime<Utc>) -> Vec<ClosureCheck> {
        self.release_with_checks(at).2
    }

    pub(super) fn release_with_checks(
        &self,
        at: DateTime<Utc>,
    ) -> (Metrics, Decision, Vec<ClosureCheck>) {
        let mut current = HashMap::new();
        let mut attempted = HashSet::new();
        for attempt in &self.attempts {
            attempted.insert(attempt.case);
            current.insert(
                (
                    attempt.case,
                    attempt.dataset_id.as_deref(),
                    attempt.build.as_str(),
                    attempt.case_version.unwrap_or(1),
                ),
                attempt,
            );
            if self.build.is_empty() {
                current.insert(
                    (
                        attempt.case,
                        attempt.dataset_id.as_deref(),
                        "",
                        attempt.case_version.unwrap_or(1),
                    ),
                    attempt,
                );
            }
        }
        let open: HashSet<_> = self
            .defects
            .iter()
            .filter(|d| d.status != DefectStatus::Closed)
            .flat_map(|d| std::iter::once(d.case).chain(d.detail.case_ids.iter().copied()))
            .collect();
        let waived: HashSet<_> = self
            .waivers
            .iter()
            .filter(|w| DateTime::parse_from_rfc3339(&w.expires).is_ok_and(|expires| expires > at))
            .map(|w| (w.case, w.attempt))
            .collect();
        let mut metrics = Metrics {
            mapped: self.mapped_count(),
            total: self.active_requirements().count(),
            planned: self.cases.len(),
            retries: self.attempts.len() - attempted.len(),
            ..Metrics::default()
        };
        let mut checks = vec![
            ClosureCheck::new(
                "Approved baseline",
                self.approved,
                "The release revision needs QA baseline approval",
                "Quality Gates",
            ),
            ClosureCheck::new(
                "Plan and target build",
                !self.plan.trim().is_empty() && !self.build.trim().is_empty(),
                "Save a plan and target build",
                "Scope & Objectives",
            ),
            ClosureCheck::new(
                "Active requirements mapped",
                metrics.total > 0 && metrics.total == metrics.mapped,
                format!("{}/{} mapped", metrics.mapped, metrics.total),
                "Coverage",
            ),
            ClosureCheck::new(
                "Requirement questions",
                !self.has_open_questions(),
                "Resolve blocking clarifications and open baseline question notes",
                "Open Questions",
            ),
            ClosureCheck::new(
                "Ready mandatory test",
                self.cases
                    .iter()
                    .any(|c| c.ready() && c.release_role() == Gate::Mandatory),
                "At least one mandatory case has completed review",
                "Test Cases",
            ),
            ClosureCheck::new(
                "Environment readiness",
                self.ready,
                "Confirm the target environment and prerequisites",
                "Readiness",
            ),
        ];
        let mut passed_cases = HashSet::new();
        let mut blocked_cases = vec![];
        let mut conditional_cases = vec![];
        for case in &self.cases {
            let variants: Vec<_> = if case.details.dataset_ids.is_empty() {
                vec![None]
            } else {
                case.details
                    .dataset_ids
                    .iter()
                    .map(|id| Some(id.as_str()))
                    .collect()
            };
            let results: Vec<_> = variants
                .iter()
                .map(|dataset| {
                    current
                        .get(&(case.id, *dataset, self.build.as_str(), case.version()))
                        .copied()
                        .filter(|attempt| {
                            case.ready()
                                && !case.needs_retest
                                && attempt.validate(case.performance()).is_ok()
                        })
                })
                .collect();
            let pass = results
                .iter()
                .all(|a| a.is_some_and(|a| a.status == Status::Pass));
            if pass {
                passed_cases.insert(case.id);
            }
            metrics.passes += usize::from(pass);
            metrics.conclusive += usize::from(
                results
                    .iter()
                    .all(|a| a.is_some_and(|a| matches!(a.status, Status::Pass | Status::Fail))),
            );
            if !open.contains(&case.id) && (case.release_role() == Gate::Optional || pass) {
                continue;
            }
            let covered = case.performance()
                && results.iter().all(|a| {
                    a.is_some_and(|a| {
                        a.status == Status::Pass
                            || a.status == Status::Fail && waived.contains(&(case.id, a.id))
                    })
                })
                && results.iter().any(|a| {
                    a.is_some_and(|a| a.status == Status::Fail && waived.contains(&(case.id, a.id)))
                });
            if !covered {
                blocked_cases.push(case.id);
            } else {
                conditional_cases.push(case.id);
            }
        }
        if blocked_cases.is_empty() {
            checks.push(ClosureCheck::new(
                "Mandatory test outcomes and linked defects",
                true,
                "No unwaived case blockers",
                "Evidence",
            ));
        } else {
            for id in blocked_cases.into_iter().take(200) {
                let item = self.cases.iter().find(|c| c.id == id).unwrap();
                let (detail, target) = if open.contains(&id) {
                    ("A linked defect remains open", "Defects")
                } else if !item.ready() {
                    ("The case awaits review", "Test Cases")
                } else if item.needs_retest {
                    ("The current case version needs a retest", "Test Cases")
                } else {
                    (
                        "Current evidence is missing, incomplete or failing",
                        "Evidence",
                    )
                };
                checks.push(ClosureCheck::new(
                    format!("TC-{id:03}"),
                    false,
                    detail,
                    target,
                ));
            }
        }
        for id in conditional_cases.into_iter().take(200) {
            checks.push(ClosureCheck::conditional(
                format!("TC-{id:03}"),
                "Active performance waiver",
                "Quality Gates",
            ));
        }
        let critical = self.critical_defects();
        for row in self.planning.get("criteria").into_iter().flatten() {
            if value(row, "phase") != "Exit" {
                continue;
            }
            let status = criterion_status(row, &metrics, critical, self.ready, at);
            let title = format!("Exit · {}", value(row, "title"));
            checks.push(if status == CriterionStatus::Waived {
                ClosureCheck::conditional(
                    title,
                    "Active exit criterion waiver",
                    "Entry & Exit Criteria",
                )
            } else {
                let detail = if status == CriterionStatus::Pending {
                    "Verification pending"
                } else if status == CriterionStatus::Met {
                    "Criterion met"
                } else {
                    "Criterion not met"
                };
                ClosureCheck::new(title, status.satisfied(), detail, "Entry & Exit Criteria")
            });
        }
        if self.suspended_with_metrics(&metrics, at) {
            checks.push(ClosureCheck::new(
                "Execution suspension",
                false,
                "Resolve the active suspension",
                "Entry & Exit Criteria",
            ));
        }
        checks.extend(self.custom_closure_checks(at, &passed_cases, &metrics));
        if self.assurance_gate_enabled() {
            let gate = &self.assurance_summary(at)["gate"];
            checks.push(ClosureCheck::new(
                "Assurance Case",
                gate["passed"] == true,
                gate["reason"].as_str().unwrap_or("Review the required assurance cases"),
                "Assurance Gaps",
            ));
        }
        let decision = if checks.iter().any(|check| check.status == "Blocking") {
            Decision::NoGo
        } else if checks.iter().any(|check| check.status == "Conditional") {
            Decision::Conditional
        } else {
            Decision::Go
        };
        (metrics, decision, checks)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn baseline() -> State {
        let mut state = State {
            revision: 1,
            plan: "Test release".into(),
            build: "v2".into(),
            approved: true,
            ready: true,
            ..State::default()
        };
        state.requirements.push(Requirement {
            id: 1,
            ..Requirement::default()
        });
        state.cases.push(Case {
            id: 1,
            req: 1,
            title: "Login".into(),
            expected: "OK".into(),
            key: "login".into(),
            gate: Gate::Mandatory,
            details: CaseDetails::default(),
            needs_retest: false,
        });
        state
            .record(
                1,
                Status::Pass,
                Source::Manual,
                None,
                "Verified".into(),
                (vec![], None),
                Default::default(),
            )
            .unwrap();
        state
    }

    fn row(data: V) -> CriterionRow {
        serde_json::from_value(data).unwrap()
    }

    #[test]
    fn release_coverage_gate_requires_all_linked_evidence_and_counts_legacy_ac() {
        let mut state = baseline();
        state.closure.settings.min_ac_coverage = Some(100);
        state.requirements[0].details.criteria.push(Criterion {
            id: 1,
            format: CriterionFormat::Text,
            text: "Valid credentials open the account".into(),
            given: String::new(),
            when: String::new(),
            then: String::new(),
            case_ids: vec![],
            examples: vec![],
        });
        let (.., decision, checks) = state.release_with_checks(Utc::now());
        assert!(decision == Decision::NoGo);
        assert!(checks.iter().any(|check| check.target == "Coverage"
            && check.rule == "Acceptance criteria passed"
            && check.status == "Blocking"));
        state.requirements[0].details.criteria[0].case_ids.push(1);
        assert!(state.release(Utc::now()).1 == Decision::Go);
        state.requirements[0].details.acceptance = "Account remains open on refresh".into();
        assert!(state.release(Utc::now()).1 == Decision::NoGo);
    }

    #[test]
    fn obsolete_builds_and_unmet_exit_criteria_block_go() {
        let mut state = baseline();
        assert!(state.release(Utc::now()).1 == Decision::Go);
        state.attempts[0].build = "v1".into();
        let (metrics, decision) = state.release(Utc::now());
        assert_eq!(metrics.conclusive, 0);
        assert!(decision == Decision::NoGo);
        state.attempts[0].build.clear();
        assert_eq!(state.release(Utc::now()).0.conclusive, 0);
        state.attempts[0].build = "v2".into();
        state.planning.insert("criteria".into(), vec![row(json!({
            "title":"Critical defects","phase":"Exit","status":"Pending","metric":"Open critical defects","operator":"At most","threshold":"0"
        }))]);
        assert!(state.release(Utc::now()).1 == Decision::Go);
        state.defects.push(Defect {
            id: 1,
            case: 1,
            attempt: 1,
            title: "Critical".into(),
            status: DefectStatus::Open,
            severity: Some("Critical".into()),
            attachments: vec![],
            reproduction: None,
            created_at: None,
            owner: None,
            assignee_id: None,
            revision: None,
            retest: None,
            detail: Default::default(),
        });
        assert!(state.release(Utc::now()).1 == Decision::NoGo);
        state.defects.clear();
        state.planning.insert(
            "criteria".into(),
            vec![row(json!({
                "title":"Manual review","phase":"Exit","status":"Not met"
            }))],
        );
        assert!(state.release(Utc::now()).1 == Decision::NoGo);
        let criterion = &mut state.planning.get_mut("criteria").unwrap()[0];
        criterion.insert("status".into(), "Waived".into());
        assert_eq!(validate_criterion(criterion, None).is_err(), true);
        criterion.insert("waiverBy".into(), "Lead".into());
        criterion.insert("waiverReason".into(), "Accepted known issue".into());
        criterion.insert("waiverUntil".into(), "2999-01-01".into());
        validate_criterion(criterion, None).unwrap();
        assert!(state.release(Utc::now()).1 == Decision::Conditional);
        state.planning.get_mut("criteria").unwrap()[0]
            .insert("waiverUntil".into(), "2000-01-01".into());
        assert!(state.release(Utc::now()).1 == Decision::NoGo);
    }

    #[test]
    fn suspension_requires_resume_and_criteria_review_keeps_definition() {
        let mut state = baseline();
        let suspend = row(
            json!({"id":"a","title":"Environment offline","phase":"Suspend","status":"Met","metric":"Manual"}),
        );
        let resume = row(
            json!({"id":"b","title":"Service restored","phase":"Resume","status":"Pending","metric":"Manual"}),
        );
        state
            .planning
            .insert("criteria".into(), vec![suspend, resume]);
        assert!(state.require_execution().is_err());
        let data = json!({"section":"criteria","rows":[
            {"id":"a","title":"Environment offline","phase":"Suspend","status":"Met","metric":"Manual"},
            {"id":"b","title":"Service restored","phase":"Resume","status":"Met","metric":"Manual","evidence":"Health check"}
        ]});
        assert!(state.criteria_review(&data));
        let mut invalid = data.clone();
        invalid["rows"][1]["title"] = json!("Changed");
        assert!(!state.criteria_review(&invalid));
        state.planning.get_mut("criteria").unwrap()[1].insert("status".into(), "Met".into());
        assert!(state.require_execution().is_ok());
        let trigger = &mut state.planning.get_mut("criteria").unwrap()[0];
        trigger.insert("metric".into(), "Build readiness".into());
        trigger.insert("operator".into(), "At most".into());
        trigger.insert("threshold".into(), "0".into());
        state.ready = false;
        assert!(state.require_execution().is_err());
    }
}
