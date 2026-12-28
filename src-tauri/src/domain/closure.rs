use super::{digest, field, model::*, now, Result, V};
use chrono::{DateTime, NaiveDate, Utc};
use serde::{Deserialize, Serialize};
use serde_json::json;
use std::collections::{BTreeMap, HashMap, HashSet};

#[derive(Default, Deserialize, Serialize)]
#[serde(default, rename_all = "camelCase")]
pub(super) struct ClosureState {
    pub settings: ClosureSettings,
    pub approvals: Vec<Approval>,
    pub signatures: Vec<ReleaseSignature>,
    pub history: Vec<ClosureEvent>,
    pub lessons: BTreeMap<String, LessonDetail>,
}

#[derive(Clone, Default, PartialEq, Deserialize, Serialize)]
#[serde(default, deny_unknown_fields, rename_all = "camelCase")]
pub(super) struct ClosureSettings {
    pub template: String,
    pub high_priority_mandatory: bool,
    pub high_risk_verified: bool,
    pub min_ac_coverage: Option<u8>,
    pub min_pass_rate: Option<u8>,
    pub max_open_critical: Option<u32>,
    pub require_product_approval: bool,
    pub require_risk_signoff: bool,
    pub require_dual_signature: bool,
    pub retention_days: Option<u32>,
    pub conditions: Vec<ReleaseCondition>,
    pub rollback: String,
    pub post_release: String,
}

#[derive(Clone, PartialEq, Deserialize, Serialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub(super) struct ReleaseCondition {
    pub action: String,
    pub owner: String,
    pub due: String,
}

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct Approval {
    role: String,
    name: String,
    note: String,
    at: String,
    revision: u64,
    evidence: String,
    decision: String,
}

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct ClosureEvent {
    at: String,
    revision: u64,
    by: String,
    reason: String,
    before: ClosureSettings,
    after: ClosureSettings,
}

#[derive(Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct ReleaseSignature {
    actor: String,
    role: String,
    at: String,
    revision: u64,
    evidence: String,
    decision: String,
    reason: String,
}

#[derive(Default, Deserialize, Serialize)]
#[serde(default, deny_unknown_fields, rename_all = "camelCase")]
pub(super) struct LessonDetail {
    pub defect_id: Option<usize>,
    pub category: String,
    pub verification: String,
    pub carry_forward: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct ClosureCheck {
    pub rule: String,
    pub status: &'static str,
    pub detail: String,
    pub target: &'static str,
}

impl ClosureCheck {
    pub(super) fn new(
        rule: impl Into<String>,
        ok: bool,
        detail: impl Into<String>,
        target: &'static str,
    ) -> Self {
        Self {
            rule: rule.into(),
            status: if ok { "Met" } else { "Blocking" },
            detail: detail.into(),
            target,
        }
    }

    pub(super) fn conditional(
        rule: impl Into<String>,
        detail: impl Into<String>,
        target: &'static str,
    ) -> Self {
        Self {
            rule: rule.into(),
            status: "Conditional",
            detail: detail.into(),
            target,
        }
    }
}

impl ClosureState {
    pub(super) fn is_empty(&self) -> bool {
        self.settings == ClosureSettings::default()
            && self.approvals.is_empty()
            && self.signatures.is_empty()
            && self.history.is_empty()
            && self.lessons.is_empty()
    }
}

fn date(text: &str) -> Option<NaiveDate> {
    NaiveDate::parse_from_str(text, "%Y-%m-%d")
        .ok()
        .filter(|day| day.to_string() == text)
}
fn short(text: &str, max: usize) -> bool {
    !text.trim().is_empty() && text.len() <= max && !text.chars().any(char::is_control)
}
fn compact_ids(items: &[String]) -> String {
    let mut text = items
        .iter()
        .take(24)
        .cloned()
        .collect::<Vec<_>>()
        .join(", ");
    if items.len() > 24 {
        text.push_str(&format!(" · {} more", items.len() - 24));
    }
    text
}

pub(crate) fn closure_release_notes(state: &V, redacted: bool) -> Result<V> {
    let state = State::deserialize(state).map_err(|_| "Invalid saved workspace")?;
    let open: HashSet<_> = state
        .defects
        .iter()
        .filter(|d| d.status != DefectStatus::Closed)
        .flat_map(|d| std::iter::once(d.case).chain(d.detail.case_ids.iter().copied()))
        .collect();
    let outcomes: HashMap<_, _> = state
        .attempts
        .iter()
        .filter(|attempt| attempt.matches_build(&state.build))
        .map(|attempt| {
            (
                (
                    attempt.case,
                    attempt.case_version.unwrap_or(1),
                    attempt.dataset_id.as_deref(),
                ),
                attempt,
            )
        })
        .collect();
    let passed: HashSet<_> = state
        .cases
        .iter()
        .filter(|test| {
            let datasets = if test.details.dataset_ids.is_empty() {
                vec![None]
            } else {
                test.details
                    .dataset_ids
                    .iter()
                    .map(|id| Some(id.as_str()))
                    .collect()
            };
            test.ready()
                && !test.needs_retest
                && !open.contains(&test.id)
                && datasets.into_iter().all(|dataset| {
                    outcomes
                        .get(&(test.id, test.version(), dataset))
                        .is_some_and(|a| {
                            a.status == Status::Pass && a.validate(test.performance()).is_ok()
                        })
                })
        })
        .map(|test| test.id)
        .collect();
    let requirements: Vec<_> = state
        .requirements
        .iter()
        .filter(|r| {
            !r.archived
                && r.details.acceptance.trim().is_empty()
                && !r.details.criteria.is_empty()
                && r.details.criteria.iter().all(|criterion| {
                    !criterion.case_ids.is_empty()
                        && criterion.case_ids.iter().all(|case| passed.contains(case))
                })
        })
        .map(|r| json!({"id":r.id,"title":if redacted { "" } else { &r.details.title }}))
        .take(100)
        .collect();
    let known: Vec<_> = state
        .defects
        .iter()
        .filter(|d| d.status != DefectStatus::Closed && d.detail.known_issue)
        .map(|d| {
            json!({"id":d.id,"title":if redacted { "" } else { &d.title },
            "workaround":if redacted { "" } else { d.detail.workaround.as_deref().unwrap_or_default() }})
        })
        .take(100)
        .collect();
    Ok(json!({"requirements":requirements,"knownIssues":known}))
}

impl State {
    pub(super) fn save_closure(&mut self, data: &V) -> Result<()> {
        let settings = ClosureSettings::deserialize(&data["settings"])
            .map_err(|_| "Invalid closure settings")?;
        if !matches!(
            settings.template.as_str(),
            "" | "Custom" | "Hotfix" | "Major release"
        ) || settings.min_ac_coverage.is_some_and(|n| n > 100)
            || settings.min_pass_rate.is_some_and(|n| n > 100)
            || settings.max_open_critical.is_some_and(|n| n > 10000)
            || settings
                .retention_days
                .is_some_and(|n| !(1..=3650).contains(&n))
            || settings.conditions.len() > 30
            || [settings.rollback.len(), settings.post_release.len()]
                .iter()
                .any(|n| *n > 4096)
            || settings.conditions.iter().any(|row| {
                !short(&row.action, 1024) || !short(&row.owner, 256) || date(&row.due).is_none()
            })
        {
            return Err(
                "Check the release thresholds, backup retention and dated release conditions"
                    .into(),
            );
        }
        let reason = field(data, "reason")?;
        if settings != self.closure.settings {
            let by = self
                .audit_actor(data)
                .unwrap_or_else(|_| if self.personal { "Personal" } else { "QA Lead" }.into());
            self.closure.history.push(ClosureEvent {
                at: now(),
                revision: self.revision,
                by,
                reason: reason.into(),
                before: self.closure.settings.clone(),
                after: settings.clone(),
            });
            if self.closure.history.len() > 100 {
                self.closure.history.remove(0);
            }
            self.closure.settings = settings;
        }
        Ok(())
    }

    fn closure_digest(&self) -> String {
        digest(
            &json!([
                self.revision,
                self.build,
                self.ready,
                self.approved,
                self.scope,
                self.plan,
                self.planning,
                self.requirements,
                self.cases,
                self.attempts,
                self.defects,
                self.waivers,
                self.closure.settings
            ])
            .to_string(),
        )
    }

    pub(super) fn audit_actor(&self, data: &V) -> Result<String> {
        if let Some(actor) = data["actor"]
            .as_str()
            .map(str::trim)
            .filter(|actor| short(actor, 256))
        {
            return Ok(actor.to_owned());
        }
        if self.personal {
            return Ok("Personal".into());
        }
        Err("Sign in to record this decision".into())
    }

    pub(super) fn audit_role(&self, data: &V) -> String {
        data["actorRole"]
            .as_str()
            .unwrap_or(if self.personal { "personal" } else { "lead" })
            .to_owned()
    }

    pub(super) fn record_closure_approval(&mut self, data: &V) -> Result<()> {
        let name = self.audit_actor(data)?;
        let actor_role = self.audit_role(data);
        let role = match actor_role.as_str() {
            "pm" => "Product owner",
            "lead" => "QA Lead",
            "personal" => match data["reviewerRole"].as_str() {
                Some("Product owner") => "Product owner",
                _ => "QA Lead",
            },
            _ => return Err("Your project role cannot record release approvals".into()),
        };
        if !self.personal
            && data["reviewerRole"]
                .as_str()
                .is_some_and(|requested| requested != role)
        {
            return Err("Your account can only record its own approval role".into());
        }
        let at = Utc::now();
        let (_, decision) = self.release(at);
        let decision = json!(decision).as_str().unwrap_or_default().to_owned();
        let evidence = self.closure_digest();
        self.closure.approvals.push(Approval {
            role: role.into(),
            name,
            note: field(data, "note")?.into(),
            at: at.to_rfc3339(),
            revision: self.revision,
            evidence,
            decision,
        });
        if self.closure.approvals.len() > 100 {
            self.closure.approvals.remove(0);
        }
        Ok(())
    }

    pub(super) fn validate_closure_sign(&self, _data: &V) -> Result<()> {
        let now = Utc::now();
        let (_, decision) = self.release(now);
        if decision == super::release::Decision::Conditional
            && (self.closure.settings.conditions.is_empty()
                || self
                    .closure
                    .settings
                    .conditions
                    .iter()
                    .any(|condition| date(&condition.due).is_none_or(|d| d < now.date_naive())))
        {
            return Err("Record release conditions with owners and current deadlines before signing Conditional".into());
        }
        if !self.personal && decision != super::release::Decision::NoGo {
            for row in self.requirements.iter().filter(|row| !row.archived) {
                if row.details.risks.iter().any(|risk| risk.acceptance.is_some()
                    && (super::governance::critical(risk) || self.closure.settings.require_risk_signoff)
                    && !super::governance::complete(row.id, risk, self.revision, &self.closure.settings, now)) {
                    return Err("Finish the required risk approvals before signing this release".into());
                }
            }
        }
        if decision != super::release::Decision::NoGo
            && self.closure.settings.require_product_approval
        {
            let evidence = self.closure_digest();
            let name = json!(decision);
            let fresh = |entry: &&Approval| {
                entry.revision == self.revision
                    && entry.evidence == evidence
                    && name == entry.decision
            };
            let qa = self
                .closure
                .approvals
                .iter()
                .rev()
                .filter(fresh)
                .find(|entry| entry.role == "QA Lead");
            let product = self
                .closure
                .approvals
                .iter()
                .rev()
                .filter(fresh)
                .find(|entry| entry.role == "Product owner");
            if !qa
                .zip(product)
                .is_some_and(|(qa, product)| !qa.name.eq_ignore_ascii_case(&product.name))
            {
                return Err(
                    "Record separate QA Lead and Product owner approvals for the current evidence"
                        .into(),
                );
            }
        }
        Ok(())
    }

    pub(super) fn active_signatures(&self, at: DateTime<Utc>) -> Vec<&ReleaseSignature> {
        if self.closure.signatures.is_empty() {
            return vec![];
        }
        let (_, decision) = self.release(at);
        let decision = json!(decision);
        let decision = decision.as_str().unwrap_or_default();
        let evidence = self.closure_digest();
        let mut seen = HashSet::new();
        self.closure
            .signatures
            .iter()
            .rev()
            .filter(|signature| {
                signature.revision == self.revision
                    && signature.evidence == evidence
                    && signature.decision == decision
                    && seen.insert(signature.actor.to_ascii_lowercase())
            })
            .collect()
    }

    pub(super) fn sign_release(&mut self, data: &V) -> Result<()> {
        let at = Utc::now();
        let actor = self.audit_actor(data)?;
        let role = self.audit_role(data);
        let (_, decision) = self.release(at);
        if !self.personal && self.closure.settings.require_dual_signature
            && !self.active_signatures(at).is_empty()
            && self.requirements.iter().filter(|row| !row.archived).flat_map(|row| &row.details.risks)
                .any(|risk| risk.status == RiskStatus::Accepted && risk.acceptance.as_ref().is_some_and(|acceptance|
                    acceptance.revision == self.revision && acceptance.by == actor)) {
            return Err("A different QA Lead must sign after the risk acceptor".into());
        }
        let evidence = self.closure_digest();
        let decision = json!(decision).as_str().unwrap_or_default().to_owned();
        if self.closure.signatures.iter().any(|signature| {
            signature.revision == self.revision
                && signature.evidence == evidence
                && signature.decision == decision
                && signature.actor.eq_ignore_ascii_case(&actor)
        }) {
            return Err(
                "You already signed this decision. A second signature must come from another person."
                    .into(),
            );
        }
        if self.closure.signatures.len() >= 100 {
            self.closure.signatures.remove(0);
        }
        self.closure.signatures.push(ReleaseSignature {
            actor: actor.clone(),
            role,
            at: at.to_rfc3339(),
            revision: self.revision,
            evidence,
            decision: decision.clone(),
            reason: field(data, "reason")?.to_owned(),
        });
        self.signoff.clear();
        let active = self.active_signatures(at);
        let required = if !self.personal && self.closure.settings.require_dual_signature { 2 } else { 1 };
        if active.len() >= required {
            let mut actors: Vec<_> = active.iter().map(|signature| signature.actor.as_str()).collect();
            actors.sort_unstable();
            actors.dedup();
            self.signoff = format!(
                "{} · {decision} · {} · {}",
                actors.join(" + "),
                now(),
                field(data, "reason")?
            );
        }
        Ok(())
    }

    pub(super) fn invalidate_stale_risk_decisions(&mut self, at: DateTime<Utc>) {
        for requirement in &mut self.requirements {
            for risk in &mut requirement.details.risks {
                if risk.acceptance.as_ref().is_some_and(|acceptance| !acceptance.evidence.is_empty())
                    && !super::governance::fresh(requirement.id, risk, self.revision, at)
                {
                    risk.status = RiskStatus::Open;
                    risk.acceptance = None;
                }
            }
        }
    }

    pub(super) fn closure_conditions_expired(
        &self,
        decision: super::release::Decision,
        at: DateTime<Utc>,
    ) -> bool {
        decision == super::release::Decision::Conditional
            && self
                .closure
                .settings
                .conditions
                .iter()
                .any(|condition| date(&condition.due).is_none_or(|day| day < at.date_naive()))
    }

    pub(super) fn active_closure_approvals(&self, at: DateTime<Utc>) -> Vec<&Approval> {
        if self.closure.approvals.is_empty() {
            return vec![];
        }
        let (_, decision) = self.release(at);
        let expected = json!(decision);
        let fingerprint = self.closure_digest();
        let mut seen = HashSet::new();
        self.closure
            .approvals
            .iter()
            .rev()
            .filter(|entry| {
                entry.revision == self.revision
                    && entry.evidence == fingerprint
                    && expected == entry.decision
                    && seen.insert(entry.role.as_str())
            })
            .collect()
    }

    pub(super) fn save_closure_lesson(&mut self, data: &V) -> Result<()> {
        let id = field(data, "id")?;
        if data.get("entry").is_some() || data["delete"] == true {
            let existing = self.catalog.get("lessons").into_iter().flatten();
            let mut rows: Vec<_> = existing
                .filter(|row| row.get("id").is_none_or(|before| before != id))
                .map(|row| json!(row))
                .collect();
            if data["delete"] == true {
                self.save_catalog(&json!({"section":"lessons","rows":rows}))?;
                self.closure.lessons.remove(id);
                return Ok(());
            }
            if data["entry"]["id"] != id {
                return Err("Lesson ID does not match".into());
            }
            rows.push(data["entry"].clone());
            self.save_catalog(&json!({"section":"lessons","rows":rows}))?;
        }
        let lesson = self
            .catalog
            .get("lessons")
            .into_iter()
            .flatten()
            .find(|row| row.get("id").is_some_and(|value| value == id))
            .ok_or("Unknown lesson")?;
        let detail =
            LessonDetail::deserialize(&data["detail"]).map_err(|_| "Invalid lesson details")?;
        if !matches!(
            detail.category.as_str(),
            "" | "Requirements"
                | "Test design"
                | "Environment"
                | "Automation"
                | "Communication"
                | "Implementation"
                | "Other"
        ) || detail.verification.len() > 4096
            || detail
                .defect_id
                .is_some_and(|id| !self.defects.iter().any(|d| d.id == id))
        {
            return Err("Choose a valid category and an existing defect".into());
        }
        if detail.carry_forward
            && lesson
                .get("value")
                .is_none_or(|value| value.trim().is_empty())
        {
            return Err("Enter a follow-up action before carrying this lesson forward".into());
        }
        self.closure.lessons.retain(|id, _| {
            self.catalog
                .get("lessons")
                .into_iter()
                .flatten()
                .any(|row| row.get("id") == Some(id))
        });
        self.closure.lessons.insert(id.into(), detail);
        Ok(())
    }

    pub(super) fn custom_closure_checks(
        &self,
        at: DateTime<Utc>,
        passed_cases: &HashSet<usize>,
        metrics: &super::release::Metrics,
    ) -> Vec<ClosureCheck> {
        let settings = &self.closure.settings;
        let mut checks = vec![];
        let active = || self.requirements.iter().filter(|row| !row.archived);
        if settings.high_priority_mandatory {
            let mandatory: HashSet<_> = self
                .cases
                .iter()
                .filter(|c| c.ready() && c.release_role() == Gate::Mandatory)
                .map(|c| c.req)
                .collect();
            let missing = active()
                .filter(|r| {
                    matches!(r.details.priority, Priority::High | Priority::Critical)
                        && !mandatory.contains(&r.id)
                })
                .map(|r| format!("REQ-{:03}", r.id))
                .collect::<Vec<_>>();
            checks.push(ClosureCheck::new(
                "High priority requirements",
                missing.is_empty(),
                if missing.is_empty() {
                    "Ready mandatory cases cover all High and Critical requirements".into()
                } else {
                    compact_ids(&missing)
                },
                "Test Cases",
            ));
        }
        if settings.high_risk_verified {
            let mut missing = vec![];
            for row in active() {
                for risk in row.details.risks.iter().filter(|risk| {
                    risk.likelihood * risk.impact >= 10 && risk.status != RiskStatus::Closed
                }) {
                    let accepted = super::governance::complete(
                        row.id,
                        risk,
                        self.revision,
                        settings,
                        at,
                    );
                    if !accepted && !risk.case_ids.iter().any(|id| passed_cases.contains(id)) {
                        missing.push(format!("REQ-{:03}/R-{:03}", row.id, risk.id));
                    }
                }
            }
            checks.push(ClosureCheck::new(
                "High risks verified or accepted",
                missing.is_empty(),
                if missing.is_empty() {
                    "Current passing evidence or valid acceptance recorded".into()
                } else {
                    compact_ids(&missing)
                },
                "Risk Register",
            ));
        }
        if let Some(target) = settings.min_ac_coverage {
            let legacy = active()
                .filter(|row| !row.details.acceptance.trim().is_empty())
                .count();
            let (valid, total) = active().flat_map(|r| r.details.criteria.iter()).fold(
                (0usize, legacy),
                |(valid, total), row| {
                    (
                        valid
                            + usize::from(
                                !row.case_ids.is_empty()
                                    && row.case_ids.iter().all(|id| passed_cases.contains(id)),
                            ),
                        total + 1,
                    )
                },
            );
            checks.push(ClosureCheck::new(
                "Acceptance criteria passed",
                total > 0 && valid * 100 >= total * target as usize,
                format!("{valid}/{total} passed · Target {target}%"),
                "Coverage",
            ));
        }
        if let Some(target) = settings.min_pass_rate {
            checks.push(ClosureCheck::new(
                "Minimum conclusive pass rate",
                metrics.conclusive > 0
                    && metrics.passes * 100 >= metrics.conclusive * target as usize,
                format!(
                    "{}/{} passed · Target {target}%",
                    metrics.passes, metrics.conclusive
                ),
                "Evidence",
            ));
        }
        if let Some(max) = settings.max_open_critical {
            let count = self
                .defects
                .iter()
                .filter(|d| {
                    d.status != DefectStatus::Closed && d.severity.as_deref() == Some("Critical")
                })
                .count();
            checks.push(ClosureCheck::new(
                "Open critical defects",
                count <= max as usize,
                format!("{count} open · Maximum {max}"),
                "Defects",
            ));
        }
        checks
    }
}
