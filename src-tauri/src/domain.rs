use chrono::Utc;
use serde_json::{json, Value as V};
use sha2::{Digest, Sha256};

pub type Result<T> = std::result::Result<T, String>;
pub fn digest(raw: &str) -> String {
    format!("{:x}", Sha256::digest(raw.as_bytes()))
}
pub fn now() -> String {
    Utc::now().to_rfc3339()
}
pub fn field<'a>(data: &'a V, key: &str) -> Result<&'a str> {
    data[key]
        .as_str()
        .map(str::trim)
        .filter(|x| !x.is_empty() && x.len() <= 4096)
        .ok_or(format!("Missing or invalid {key} (max 4096 bytes)"))
}
#[cfg(test)]
pub fn rows(a: &V) -> &[V] {
    a.as_array().map(Vec::as_slice).unwrap_or_default()
}
pub const QUALITY: [&str; 9] = [
    "Functional suitability",
    "Performance efficiency",
    "Compatibility",
    "Interaction capability",
    "Reliability",
    "Security",
    "Maintainability",
    "Flexibility",
    "Safety",
];

pub(crate) mod catalog;
pub(crate) use catalog::development;
mod execution;
mod model;
pub(crate) mod planning;
mod release;
mod requirements;
#[cfg(test)]
mod tests;

pub use execution::{ImportedAttempt, K6Summary};
use model::*;
mod development;
mod environment;
mod test_runs;
mod closure;
mod assurance;
mod governance;
pub(crate) use closure::closure_release_notes;
pub(crate) mod evidence;
use serde::Deserialize;

pub fn new_state() -> V {
    json!(State {
        revision: 1,
        ..State::default()
    })
}

pub fn calculate(state: &mut V) {
    let Ok(current) = State::deserialize(&*state) else {
        if state.is_object() {
            state["decision"] = json!("No-go");
            state["signoff"] = json!("");
            state["ready"] = json!(false);
        }
        return;
    };
    state["requirements"] = json!(current.requirements);
    let at = Utc::now();
    let (metrics, decision) = current.release(at);
    state["closureChecks"] = json!(current.closure_checks(at));
    state["activeClosureApprovals"] = json!(current.active_closure_approvals(at));
    state["activeSignatures"] = json!(current.active_signatures(at));
    if !current.assurance.is_empty() {
        state["assuranceSummary"] = current.assurance_summary(at);
    }
    if state["decision"] != json!(decision) || current.closure_conditions_expired(decision, at) {
        state["signoff"] = json!("");
    }
    state["metrics"] = json!(metrics);
    state["decision"] = json!(decision);
}

// Decode into an isolated aggregate. A rejected command, including a late
// mapping failure in an import, never partially changes the caller's state.
fn change(
    state: &mut V,
    lessons_only: bool,
    command: impl FnOnce(&mut State) -> Result<()>,
) -> Result<()> {
    let mut current = State::deserialize(&*state).map_err(|_| "Invalid workspace state")?;
    if !lessons_only {
        current.signoff.clear();
    }
    command(&mut current)?;
    if state["scope"] != json!(current.scope) || state["plan"] != json!(current.plan) || state["build"] != json!(current.build) {
        current.planning_event("scope", "Scope, plan or target build updated".into());
    }
    let at = Utc::now();
    current.invalidate_stale_risk_decisions(at);
    current.invalidate_assurance_reviews(at);
    let (metrics, decision) = current.release(at);
    if lessons_only && (state["decision"] != json!(decision) || current.closure_conditions_expired(decision, at)) {
        current.signoff.clear();
    }
    let closure_checks = current.closure_checks(at);
    let approvals = json!(current.active_closure_approvals(at));
    let signatures = json!(current.active_signatures(at));
    let assurance_summary = (!current.assurance.is_empty()).then(|| current.assurance_summary(at));
    *state = json!(current);
    state["closureChecks"] = json!(closure_checks);
    state["activeClosureApprovals"] = approvals;
    state["activeSignatures"] = signatures;
    if let Some(summary) = assurance_summary {
        state["assuranceSummary"] = summary;
    }
    state["metrics"] = json!(metrics);
    state["decision"] = json!(decision);
    Ok(())
}

pub fn revise(state: &mut V) -> Result<()> {
    change(state, false, |s| {
        if !s.approved {
            return Err("Baseline is still editable".into());
        }
        for defect in &mut s.defects {
            defect.revision.get_or_insert(s.revision);
        }
        s.archive_test_runs();
        *s = State {
            revision: s.revision.checked_add(1).ok_or("Revision limit reached")?,
            version: s.version,
            scope: std::mem::take(&mut s.scope),
            catalog: std::mem::take(&mut s.catalog),
            planning: std::mem::take(&mut s.planning),
            planning_baseline: s.planning_baseline.take(),
            planning_history: std::mem::take(&mut s.planning_history),
            environment_checks: std::mem::take(&mut s.environment_checks),
            readiness_history: std::mem::take(&mut s.readiness_history),
            test_runs: std::mem::take(&mut s.test_runs),
            http_requests: std::mem::take(&mut s.http_requests),
            closure: std::mem::take(&mut s.closure),
            assurance: std::mem::take(&mut s.assurance),
            plan: std::mem::take(&mut s.plan),
            build: std::mem::take(&mut s.build),
            quality: std::mem::take(&mut s.quality),
            last_requirement_id: s.last_requirement_id,
            requirements: std::mem::take(&mut s.requirements),
            cases: std::mem::take(&mut s.cases),
            defects: std::mem::take(&mut s.defects),
            ..State::default()
        };
        Ok(())
    })
}

#[cfg(test)]
pub fn import_from(state: &mut V, format: &str, items: Vec<ImportedAttempt>) -> Result<()> {
    import_results(state, format, items, &json!({}), false)
}

pub(crate) fn import_results(state: &mut V, format: &str, items: Vec<ImportedAttempt>, context: &V, personal: bool) -> Result<()> {
    change(state, false, |s| {
        s.personal = personal;
        s.import(format, items, context)
    })
}

pub(crate) fn execution_ready(state: &V) -> bool {
    State::deserialize(state).is_ok_and(|s| s.ready || s.readiness_override_active())
}

pub(crate) fn check_execution(state: &V) -> Result<()> {
    State::deserialize(state).map_err(|_| "Invalid workspace state")?.require_execution()
}

pub(crate) fn is_planning_review(state: &V, data: &V) -> bool {
    State::deserialize(state).is_ok_and(|state| state.criteria_review(data))
}

impl State {
    fn save_scope(&mut self, data: &V) -> Result<()> {
        let mut scope = Scope::deserialize(&data["scope"]).map_err(|_| "Invalid scope")?;
        field(&data["scope"], "objectives")?;
        if [
            &scope.objectives,
            &scope.included,
            &scope.excluded,
            &scope.assumptions,
        ]
        .iter()
        .any(|text| text.len() > 4096)
        {
            return Err("Scope fields must be at most 4096 bytes each".into());
        }
        // Older clients submit the original free-text scope only.
        if data["scope"].get("exclusions").is_none() {
            scope.exclusions = self.scope.exclusions.clone();
        }
        if data["scope"].get("objectiveMeasures").is_none() {
            scope.objective_measures = self.scope.objective_measures.clone();
        }
        if data["scope"].get("assumptionReviews").is_none() {
            scope.assumption_reviews = self.scope.assumption_reviews.clone();
        }
        if scope.exclusions.len() > 200 || scope.objective_measures.len() > 200
            || scope.assumption_reviews.len() > 200 {
            return Err("Each structured scope section accepts up to 200 entries".into());
        }
        let text_valid = |text: &str| !text.trim().is_empty() && text.len() <= 4096;
        if scope.exclusions.iter().any(|row| !text_valid(&row.item) || !text_valid(&row.reason)) {
            return Err("Every exclusion requires an item and a reason (max 4096 bytes each)".into());
        }
        for objective in &scope.objective_measures {
            if !text_valid(&objective.objective) || !text_valid(&objective.measure)
                || !text_valid(&objective.exit_criterion) {
                return Err("Every objective requires a success measure and an exit criterion".into());
            }
            let exists = self.planning.get("criteria").into_iter().flatten().any(|row| {
                row.get("phase").is_some_and(|phase| phase == "Exit") &&
                    (row.get("id") == Some(&objective.exit_criterion)
                        || row.get("title").is_some_and(|title| {
                            objective.exit_criterion.strip_prefix("title:") == Some(title.as_str())
                        }))
            });
            if !exists && !self.scope.objective_measures.contains(objective) {
                return Err("Choose an existing exit criterion for the objective".into());
            }
        }
        if scope.assumption_reviews.iter().any(|row| !text_valid(&row.assumption) || row.evidence.len() > 4096) {
            return Err("Every assumption requires a description (max 4096 bytes per field)".into());
        }
        let active: std::collections::HashSet<_> = self
            .requirements
            .iter()
            .filter(|r| !r.archived)
            .map(|r| r.id)
            .collect();
        scope.requirements.sort_unstable();
        if scope.requirements.windows(2).any(|pair| pair[0] == pair[1])
            || scope.requirements.iter().any(|id| !active.contains(id))
        {
            return Err("Select unique active requirements".into());
        }
        if data.get("plan").is_some() || data.get("build").is_some() {
            let text = |key: &str| {
                data[key]
                    .as_str()
                    .filter(|v| v.len() <= 4096)
                    .ok_or("Supply plan and build together (max 4096 bytes each)")
            };
            self.plan = text("plan")?.to_owned();
            let build = text("build")?;
            if !self.build.is_empty() && self.build != build {
                self.ready = false;
                self.invalidated = Some("Target build changed".into());
            }
            self.build = build.to_owned();
        }
        self.scope = scope;
        Ok(())
    }

    fn save_plan(&mut self, data: &V) -> Result<()> {
        self.plan = field(data, "plan")?.into();
        let build = field(data, "build")?;
        if !self.build.is_empty() && self.build != build {
            self.ready = false;
            self.invalidated = Some("Target build changed".into());
        }
        self.build = build.into();
        for review in self.planning.get("quality").into_iter().flatten() {
            let name = review
                .get("title")
                .ok_or("Missing quality characteristic")?;
            let expected = match review.get("decision").map(String::as_str) {
                Some("Include") => "",
                Some("Exclude") => review.get("notes").ok_or("Missing exclusion reason")?,
                _ => return Err("Invalid quality decision".into()),
            };
            if data["quality"][name].as_str() != Some(expected) {
                return Err(format!("Update {name} in Quality Characteristics first"));
            }
        }
        for name in QUALITY {
            let reason = data["quality"][name]
                .as_str()
                .filter(|v| v.len() <= 512)
                .ok_or("Review all nine quality characteristics")?;
            if !reason.is_empty() && reason.trim().is_empty() {
                return Err("N/A needs a reason".into());
            }
            self.quality.insert(name.into(), reason.into());
        }
        Ok(())
    }

    fn approve(&mut self) -> Result<()> {
        if self.has_open_questions() {
            return Err("Resolve open requirement questions before approval".into());
        }
        if !self.baseline_complete() {
            return Err("Save plan, map every requirement and include a mandatory gate".into());
        }
        for item in &mut self.requirements {
            item.record_risk_scores(self.revision, &self.build);
        }
        self.approved = true;
        self.approved_at = Some(now());
        Ok(())
    }

    fn confirm_ready(&mut self, data: &V) -> Result<()> {
        if (!self.personal && !self.approved)
            || !["build", "access", "data", "target", "plugins"]
                .iter()
                .all(|k| data[*k] == true)
        {
            return Err("Approve baseline and confirm every readiness check".into());
        }
        self.ready = true;
        self.invalidated = None;
        self.readiness_override = None;
        self.note_readiness("Confirmed","Build, access, data, target and adapter checklist confirmed",data["actor"].as_str().unwrap_or("Workspace"));
        Ok(())
    }

    fn record_result(&mut self, data: &V, source: Source) -> Result<()> {
        self.require_execution()?;
        self.validate_run_record(data)?;
        let (environment, device_id) = self.environment_snapshot(data)?;
        let case = self
            .cases
            .iter()
            .find(|c| data["case"] == c.id)
            .ok_or("Unknown case")?;
        let status = Status::deserialize(&data["status"]).map_err(|_| "Invalid status")?;
        if status == Status::Unknown {
            return Err("Invalid status".into());
        }
        let attachments = data
            .get("attachments")
            .map(requirements::attachments)
            .transpose()?
            .unwrap_or_default();
        self.record(
            case.id,
            status,
            source,
            match data.get("category") {
                None => None,
                Some(value) => Some(
                    value
                        .as_str()
                        .filter(|s| {
                            matches!(
                                *s,
                                "Manual Testing"
                                    | "API Testing"
                                    | "Security Testing"
                                    | "Accessibility Testing"
                                    | "Compatibility Testing"
                            )
                        })
                        .ok_or("Unknown manual category")?
                        .to_owned(),
                ),
            },
            evidence::safe_text(field(data, "evidence")?),
            (vec![], None),
            execution::AttemptTarget {
                dataset_id: data.get("datasetId").map(|_| field(data,"datasetId").map(str::to_owned)).transpose()?,
                duration_ms: data.get("durationMs").map(|v|v.as_u64().ok_or("Invalid execution duration")).transpose()?,
                environment,
                device_id,
            },
        )?;
        self.attempts
            .last_mut()
            .ok_or("Missing attempt")?
            .attachments = attachments;
        self.finish_run_record(data)?;
        Ok(())
    }

    fn execute(&mut self, op: &str, data: &V) -> Result<()> {
        if matches!(
            op,
            "plan"
                | "scope"
                | "planning"
                | "planning_template"
                | "requirement"
                | "requirement_delete"
                | "requirements_bulk"
                | "requirements_import"
                | "case"
                | "case_update"
                | "case_batch"
                | "approve"
        ) && self.approved && !(op == "planning" && self.criteria_review(data))
        {
            return Err("Approved baseline is immutable. Start a revision.".into());
        }
        if matches!(
            op,
            "manual" | "http_test" | "finding_files" | "defect" | "transition" | "waive" | "sign"
        ) {
            self.require_ready()?;
        }
        match op {
            "plan" => self.save_plan(data)?,
            "scope" => self.save_scope(data)?,
            "catalog" => self.save_catalog(data)?,
            "planning" => self.save_planning(data)?,
            "planning_approve" => self.approve_planning(data)?,
            "planning_comment" => self.comment_planning(data)?,
            "planning_template" => self.import_planning_template(data)?,

            "requirement" => self.save_requirement(data)?,
            "risk_accept" => self.accept_risk(data)?,
            "risk_endorse" => self.endorse_risk(data)?,
            "risk_from_defect" => self.risk_from_defect(data)?,
            "requirement_delete" => self.delete_requirements(data)?,
            "requirements_bulk" => self.bulk_requirements(data)?,
            "requirements_import" => self.import_requirements(data)?,
            "case" => { self.add_development_case(data)?; }
            "case_update" => self.update_development_case(data)?,
            "case_batch" => self.batch_development_cases(data)?,
            "approve" => self.approve()?,
            "ready" => self.confirm_ready(data)?,
            "environment_event" => self.environment_event(data)?,
            "readiness_override" => self.override_readiness(data)?,
            "run_create" => self.create_test_run(data)?,
            "run_update" => self.update_test_run(data)?,
            "run_draft" => self.save_test_run_draft(data)?,
            "defect_update" => self.update_defect_detail(data)?,
            "closure_settings" => self.save_closure(data)?,
            "closure_approval" => self.record_closure_approval(data)?,
            "closure_lesson" => self.save_closure_lesson(data)?,
            "assurance" => self.edit_assurance(data)?,
            "evidence_correct" => self.correct_evidence(data)?,
            "invalidate" => {
                self.ready = false;
                self.invalidated = Some(field(data, "reason")?.into());
                self.readiness_override = None;
                self.note_readiness("Invalidated",field(data,"reason")?,data["actor"].as_str().unwrap_or("Workspace"));
            }
            "manual" => self.record_result(data, Source::Manual)?,
            "http_test" if self.personal => self.record_result(data, Source::Http)?,
            "http_request_save" if self.personal => self.save_http_request(data)?,
            "defect" => self.open_defect(data)?,
            "finding_files" => {
                let files = match field(data, "kind")? {
                    "attempt" => self
                        .attempts
                        .iter_mut()
                        .find(|a| data["id"] == a.id)
                        .map(|a| &mut a.attachments),
                    "defect" => self
                        .defects
                        .iter_mut()
                        .find(|d| {
                            data["id"] == d.id && d.revision.is_none_or(|r| r == self.revision)
                        })
                        .map(|d| &mut d.attachments),
                    _ => None,
                }
                .ok_or("Choose a record in this revision.")?;
                let extra = requirements::attachments(&data["attachments"])?;
                if extra.is_empty() {
                    return Err("Select an attachment.".into());
                }
                let mut combined = files.clone();
                combined.extend(extra);
                *files = requirements::attachments(&serde_json::json!(combined))?;
            }
            "transition" => self.transition(data)?,
            "waive" => self.waive(data)?,
            "sign" => {
                self.validate_closure_sign(data)?;
                self.sign_release(data)?;
            }
            _ => return Err("Unknown operation".into()),
        }
        Ok(())
    }
}

pub fn personal_apply(state: &mut V, op: &str, data: &V) -> Result<()> {
    change(
        state,
        preserves_signoff(state, op, data) || op == "http_request_save",
        |s| {
            s.personal = true;
            s.execute(op, data)
        },
    )
}

pub fn apply(state: &mut V, op: &str, data: &V) -> Result<()> {
    change(
        state,
        preserves_signoff(state, op, data),
        |s| s.execute(op, data),
    )
}

fn preserves_signoff(state: &V, op: &str, data: &V) -> bool {
    if op == "assurance" {
        if data["action"] == "policy" { return false; }
        if matches!(data["action"].as_str(), Some("comment" | "freeze")) { return true; }
        return !State::deserialize(state).is_ok_and(|s| {
            data["caseId"].as_str().is_some_and(|id| s.assurance_tracks_case(id))
        });
    }
    matches!(op, "risk_from_defect" | "planning_comment" | "planning_approve" | "closure_lesson" | "closure_approval")
        || op == "catalog" && data["section"] == "lessons"
}
