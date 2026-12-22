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
    let (metrics, decision) = current.release(Utc::now());
    if state["decision"] != json!(decision) {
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
    let (metrics, decision) = current.release(Utc::now());
    if lessons_only && state["decision"] != json!(decision) {
        current.signoff.clear();
    }
    *state = json!(current);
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
        *s = State {
            revision: s.revision.checked_add(1).ok_or("Revision limit reached")?,
            version: s.version,
            scope: std::mem::take(&mut s.scope),
            catalog: std::mem::take(&mut s.catalog),
            planning: std::mem::take(&mut s.planning),
            plan: std::mem::take(&mut s.plan),
            build: std::mem::take(&mut s.build),
            quality: std::mem::take(&mut s.quality),
            requirements: std::mem::take(&mut s.requirements),
            cases: std::mem::take(&mut s.cases),
            defects: std::mem::take(&mut s.defects),
            ..State::default()
        };
        Ok(())
    })
}

pub fn import_from(state: &mut V, format: &str, items: Vec<ImportedAttempt>) -> Result<()> {
    change(state, false, |s| s.import(format, items))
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
            self.build = text("build")?.to_owned();
        }
        self.scope = scope;
        Ok(())
    }

    fn save_plan(&mut self, data: &V) -> Result<()> {
        self.plan = field(data, "plan")?.into();
        self.build = field(data, "build")?.into();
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

    fn add_case(&mut self, data: &V) -> Result<()> {
        let requirement = self
            .requirements
            .iter()
            .find(|r| data["req"] == r.id && !r.archived)
            .ok_or("Unknown requirement")?;
        let key = field(data, "key")?;
        if self.cases.iter().any(|c| c.key == key) {
            return Err("Mapping key already used".into());
        }
        if data.get("steps").is_some() {
            let details = self.catalog.entry("caseDetails".into()).or_default();
            if details.len() >= 200 {
                return Err("Case details limit reached".into());
            }
            let preconditions = data["preconditions"]
                .as_str()
                .filter(|v| v.len() <= 4096)
                .ok_or("Invalid preconditions")?;
            details.push(std::collections::BTreeMap::from([
                ("id".into(), (self.cases.len() + 1).to_string()),
                ("title".into(), field(data, "title")?.into()),
                ("notes".into(), field(data, "steps")?.into()),
                ("value".into(), preconditions.into()),
            ]));
        }
        self.cases.push(Case {
            id: self.cases.len() + 1,
            req: requirement.id,
            key: key.into(),
            title: field(data, "title")?.into(),
            expected: field(data, "expected")?.into(),
            gate: Gate::deserialize(&data["gate"]).map_err(|_| "Invalid gate")?,
        });
        Ok(())
    }

    fn approve(&mut self) -> Result<()> {
        if self.has_open_questions() {
            return Err("Resolve open requirement questions before approval".into());
        }
        if !self.baseline_complete() {
            return Err("Save plan, map every requirement and include a mandatory gate".into());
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
        Ok(())
    }

    fn record_result(&mut self, data: &V, source: Source) -> Result<()> {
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
            field(data, "evidence")?.into(),
            (vec![], None),
        )?;
        self.attempts
            .last_mut()
            .ok_or("Missing attempt")?
            .attachments = attachments;
        Ok(())
    }

    fn execute(&mut self, op: &str, data: &V) -> Result<()> {
        if matches!(
            op,
            "plan"
                | "scope"
                | "planning"
                | "requirement"
                | "requirements_bulk"
                | "requirements_import"
                | "case"
                | "approve"
        ) && self.approved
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

            "requirement" => self.save_requirement(data)?,
            "requirements_bulk" => self.bulk_requirements(data)?,
            "requirements_import" => self.import_requirements(data)?,
            "case" => self.add_case(data)?,
            "approve" => self.approve()?,
            "ready" => self.confirm_ready(data)?,
            "invalidate" => {
                self.ready = false;
                self.invalidated = Some(field(data, "reason")?.into());
            }
            "manual" => self.record_result(data, Source::Manual)?,
            "http_test" if self.personal => self.record_result(data, Source::Http)?,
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
                let (_, decision) = self.release(Utc::now());
                let label = match decision {
                    release::Decision::Go => "Go",
                    release::Decision::NoGo => "No-go",
                    release::Decision::Conditional => "Conditional",
                };
                let signer = if self.personal { "Personal" } else { "Lead" };
                self.signoff = format!(
                    "{signer} · {label} · {} · {}",
                    now(),
                    field(data, "reason")?
                );
            }
            _ => return Err("Unknown operation".into()),
        }
        Ok(())
    }
}

pub fn personal_apply(state: &mut V, op: &str, data: &V) -> Result<()> {
    change(
        state,
        op == "catalog" && data["section"] == "lessons",
        |s| {
            s.personal = true;
            s.execute(op, data)
        },
    )
}
pub fn personal_import(state: &mut V, format: &str, items: Vec<ImportedAttempt>) -> Result<()> {
    change(state, false, |s| {
        s.personal = true;
        s.import(format, items)
    })
}

pub fn apply(state: &mut V, op: &str, data: &V) -> Result<()> {
    change(
        state,
        op == "catalog" && data["section"] == "lessons",
        |s| s.execute(op, data),
    )
}
