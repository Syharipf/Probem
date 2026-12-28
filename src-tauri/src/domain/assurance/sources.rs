use super::{assess::Status, json, reference_fingerprint, AssuranceCase, Graph, Kind, Node, RefKind, Reference, Result, State, V};
use crate::domain::model::{Attempt, Case, ClarificationStatus, Defect, DefectStatus, Requirement, Status as Outcome};
use std::collections::{BTreeMap, HashMap, HashSet};

type CatalogRow = BTreeMap<String, String>;

pub(super) struct Index<'a> {
    pub state: &'a State,
    requirements: HashMap<usize, &'a Requirement>,
    cases: HashMap<usize, &'a Case>,
    attempts: HashMap<usize, &'a Attempt>,
    cases_of_requirement: HashMap<usize, Vec<usize>>,
    attempts_of_case: HashMap<usize, Vec<&'a Attempt>>,
    defects_of_case: HashMap<usize, Vec<&'a Defect>>,
    defects: HashMap<usize, &'a Defect>,
}

pub(super) struct Resolved {
    pub title: String,
    pub fingerprint: String,
    pub cases: Vec<usize>,
    pub state: V,
}

impl Resolved {
    fn new(title: String, stamp: V, cases: Vec<usize>, state: V) -> Self {
        Self { title, fingerprint: reference_fingerprint(&stamp), cases, state }
    }
}

impl<'a> Index<'a> {
    pub fn new(state: &'a State) -> Self {
        let mut cases_of_requirement = HashMap::<usize, Vec<usize>>::new();
        let mut attempts_of_case = HashMap::<usize, Vec<&Attempt>>::new();
        let mut defects_of_case = HashMap::<usize, Vec<&Defect>>::new();
        for test in &state.cases {
            cases_of_requirement.entry(test.req).or_default().push(test.id);
        }
        for attempt in &state.attempts {
            attempts_of_case.entry(attempt.case).or_default().push(attempt);
        }
        for defect in &state.defects {
            for id in std::iter::once(defect.case).chain(defect.detail.case_ids.iter().copied()) {
                defects_of_case.entry(id).or_default().push(defect);
            }
        }
        Self {
            state, cases_of_requirement, attempts_of_case, defects_of_case,
            requirements: state.requirements.iter().map(|row| (row.id,row)).collect(),
            cases: state.cases.iter().map(|row| (row.id,row)).collect(),
            attempts: state.attempts.iter().map(|row| (row.id,row)).collect(),
            defects: state.defects.iter().map(|row| (row.id,row)).collect(),
        }
    }

    pub fn revision(&self) -> u64 { self.state.revision }

    fn row<'b>(&'b self, section: &str, id: &str, planning: bool) -> Option<&'a CatalogRow> {
        let source = if planning { &self.state.planning } else { &self.state.catalog };
        source.get(section)?.iter().find(|row| row.get("id").is_some_and(|value| value == id))
    }

    pub fn validate_scope(&self, graph: &Graph) -> Result<()> {
        if graph.environment_id.as_deref().is_some_and(|id| self.row("configuration",id,false).is_none()) {
            return Err("Choose an existing project environment".into());
        }
        if let Some(id) = &graph.device_id {
            let row = self.row("devices",id,false).ok_or("Choose an existing project device")?;
            let owner = row.get("environment").filter(|id| !id.is_empty());
            if owner.zip(graph.environment_id.as_ref()).is_some_and(|(device, graph)| device != graph) {
                return Err("The device belongs to another environment".into());
            }
        }
        Ok(())
    }

    pub fn scope_stamp(&self, graph: &Graph) -> V {
        let environment = graph.environment_id.as_deref().and_then(|id|self.row("configuration",id,false));
        let device = graph.device_id.as_deref().and_then(|id|self.row("devices",id,false));
        json!([graph.environment_id,environment,graph.device_id,device,self.state.build,self.state.revision])
    }

    pub fn validate_ref_shape(&self, reference: &Reference) -> Result<()> {
        if reference.id.trim() != reference.id || reference.id.is_empty()
            || reference.id.len() > 256 || reference.id.chars().any(char::is_control)
            || reference.requirement_id == Some(0)
            || reference.attachment_id.as_ref().is_some_and(|id|
                id.is_empty() || id.len() > 180 || id.chars().any(char::is_control))
        {
            return Err("Invalid assurance source identifier".into());
        }
        if !reference.execution_evidence() && reference.revision.is_some() {
            return Err("Only execution evidence is bound to an execution revision".into());
        }
        Ok(())
    }

    pub fn stamp(&self, reference: &mut Reference) -> Result<()> {
        if reference.execution_evidence() {
            if reference.revision.is_some_and(|revision| revision != self.state.revision) {
                return Err("Select replacement evidence from this revision".into());
            }
            reference.revision = Some(self.state.revision);
        }
        reference.expected = Some(self.resolve(reference).ok_or("Choose an existing project source to link")?.fingerprint);
        Ok(())
    }

    fn req(&self, id: usize) -> Option<&'a Requirement> {
        self.requirements.get(&id).copied().filter(|record| !record.archived)
    }

    fn req_cases(&self, id: usize) -> Vec<usize> {
        self.cases_of_requirement.get(&id).cloned().unwrap_or_default()
    }

    fn requirement_stamp(&self, req: &Requirement) -> V {
        let details=&req.details;
        let criteria=details.criteria.iter().map(|criterion| {
            json!([criterion.id,criterion.format,criterion.text,criterion.given,criterion.when,
                criterion.then,criterion.examples])
        }).collect::<Vec<_>>();
        json!([req.id, details.title,details.description,details.kind,details.source,details.status,
            details.dependencies,details.acceptance,criteria])
    }

    fn case_stamp(&self, test: &Case) -> Option<V> {
        let requirement = self.req(test.req)?;
        let linked = requirement.details.criteria.iter().filter(|criterion| criterion.case_ids.contains(&test.id))
            .map(|criterion| criterion.id).collect::<Vec<_>>();
        Some(json!([test.id,test.req,test.title,test.expected,test.key,test.gate,test.details,
            self.requirement_stamp(requirement),linked]))
    }

    fn attempt(&self, reference: &Reference) -> Option<&'a Attempt> {
        if reference.revision != Some(self.state.revision) { return None; }
        let attempt = self.attempts.get(&reference.numeric()?).copied()?;
        if reference.attachment_id.as_ref().is_some_and(|id| !attempt.attachments.contains(id)) {
            return None;
        }
        Some(attempt)
    }

    pub fn resolve(&self, reference: &Reference) -> Option<Resolved> {
        let id = || reference.numeric();
        let scoped = || self.req(reference.requirement_id?);
        let simple = |label: &str, source: V| Resolved::new(label.into(),source,vec![],V::Null);
        Some(match reference.kind {
            RefKind::Requirement => {
                let req = self.req(id()?)?;
                Resolved::new(req.details.title.clone(),self.requirement_stamp(req),self.req_cases(req.id),
                    json!({"status":req.details.status}))
            }
            RefKind::Criterion => {
                let req = scoped()?;
                let id = reference.id.parse::<u64>().ok()?;
                let ac = req.details.criteria.iter().find(|row| row.id == id)?;
                let title = if ac.text.is_empty() { &ac.then } else { &ac.text };
                Resolved::new(title.clone(),json!([self.requirement_stamp(req),ac]),ac.case_ids.clone(),V::Null)
            }
            RefKind::Risk => {
                let req = scoped()?;
                let id=reference.id.parse::<u64>().ok()?;
                let risk = req.details.risks.iter().find(|row| row.id == id)?;
                let stamp = json!([risk.id,risk.title,risk.description,risk.likelihood,risk.impact,risk.mitigation,
                    risk.residual_impact,risk.residual_likelihood,risk.case_ids,risk.defect_id]);
                let mut cases = risk.case_ids.clone();
                if let Some(defect) = risk.defect_id.and_then(|id| self.defects.get(&id)) {
                    cases.push(defect.case);
                    cases.extend_from_slice(&defect.detail.case_ids);
                }
                Resolved::new(risk.title.clone(),stamp,cases,json!({"status":risk.status}))
            }
            RefKind::Case => {
                let test = self.cases.get(&id()?)?;
                Resolved::new(test.title.clone(), self.case_stamp(test)?,vec![test.id],json!({"version":test.version()}))
            }
            RefKind::Attempt | RefKind::Evidence => {
                let attempt = self.attempt(reference)?;
                let test = self.cases.get(&attempt.case)?;
                let title = format!("Attempt {} · {}",attempt.id,test.title);
                let stamp = json!([self.state.revision,self.case_stamp(test)?,attempt]);
                Resolved::new(title,stamp,vec![test.id],json!({"outcome":attempt.status,
                    "build":attempt.build,"caseId":test.id,"caseVersion":attempt.case_version,
                    "datasetId":attempt.dataset_id,"environmentId":attempt.environment_id(),"deviceId":attempt.device_id,
                    "attachmentId":reference.attachment_id,"at":attempt.at}))
            }
            RefKind::Document if reference.requirement_id.is_some() || reference.attachment_id.is_some() => {
                let req = self.req(reference.requirement_id.or_else(id)?)?;
                let attachment = reference.attachment_id.as_deref().unwrap_or(&reference.id);
                if !req.details.attachments.iter().any(|item| item == attachment) { return None; }
                let title = attachment.split_once('-').map(|(_, name)| name).unwrap_or(attachment);
                Resolved::new(title.to_owned(),json!([req.id,attachment,self.requirement_stamp(req)]),vec![],
                    json!({"attachmentId":attachment,"requirementId":req.id}))
            }
            RefKind::Document | RefKind::Deliverable => {
                let row=self.row("deliverables",&reference.id,true)?;
                simple(row.get("title")?,json!(row))
            }
            RefKind::Defect => {
                let defect = self.defects.get(&id()?)?;
                let cases = std::iter::once(defect.case).chain(defect.detail.case_ids.iter().copied()).collect();
                // Preserve the source binding as the issue changes lifecycle.
                // The review fingerprint independently includes the current defect state.
                Resolved::new(defect.title.clone(),json!([defect.id,defect.case,defect.detail.case_ids]),
                    cases,json!({"id":defect.id,"status":defect.status,"history":defect.detail.history}))
            }
            RefKind::Environment | RefKind::Device => {
                let section = if reference.kind==RefKind::Environment { "configuration" } else { "devices" };
                let row=self.row(section,&reference.id,false)?;
                simple(row.get("title")?,json!(row))
            }
            RefKind::Planning => {
                let mut id=reference.id.as_str();
                let section = id.split_once(':').filter(|(section,_)| self.state.planning.contains_key(*section));
                if let Some((section, key))=section {
                    id=key;
                    let row=self.row(section,id,true)?;
                    simple(row.get("title")?,json!(row))
                } else if matches!(id, "scope" | "plan" | "strategy") {
                    simple("Planning scope and strategy",json!([self.state.plan,self.state.scope,self.state.build]))
                } else {
                    let row=self.state.planning.values().flatten().find(|row| row.get("id").is_some_and(|key| key == id))?;
                    simple(row.get("title")?,json!(row))
                }
            }
            RefKind::Assumption => {
                let item=self.state.scope.assumption_reviews.get(id()?.checked_sub(1)?)?;
                simple(&item.assumption,json!(item))
            }
            RefKind::Clarification => {
                let req=scoped()?;
                let id=reference.id.parse::<u64>().ok()?;
                let row=req.details.clarifications.iter().find(|row| row.content.id == id)?;
                Resolved::new(row.content.question.clone(),json!([req.id,row.content.id]),self.req_cases(req.id),
                    json!({"status":row.content.status,"answer":row.content.answer,"resolvedAt":row.resolved_at}))
            }
            RefKind::ExitCriterion => {
                let row=self.row("criteria",&reference.id,true)?;
                if row.get("phase").is_none_or(|phase| phase != "Exit") { return None; }
                simple(row.get("title")?,json!(row))
            }
        })
    }

    pub fn document_fingerprint(&self,node:&Node, graph:&Graph) -> Result<String> {
        if node.kind != Kind::Solution { return Err("Choose a Solution to verify document evidence".into()); }
        let refs=node.refs.iter().filter(|reference|matches!(reference.kind,RefKind::Document|RefKind::Deliverable))
            .map(|reference| self.resolve(reference).filter(|record| reference.expected.as_ref()==Some(&record.fingerprint))
                .map(|record|record.fingerprint).ok_or_else(||"Review and refresh changed document references first".to_owned()))
            .collect::<Result<Vec<_>>>()?;
        if refs.is_empty() { return Err("Link at least one project document".into()); }
        Ok(reference_fingerprint(&json!([node.id,node.title,node.description,refs,self.scope_stamp(graph)])))
    }

    pub fn evaluate_reference(&self, reference: &Reference, graph: &Graph, document_verified: bool)
        -> (Status, String, V)
    {
        let Some(record) = self.resolve(reference) else {
            return (Status::Stale,"Linked evidence is missing, archived, or from a previous revision".into(),V::Null);
        };
        let label = &record.title;
        let changed = reference.expected.as_ref() != Some(&record.fingerprint);
        let mut observation = json!([record.fingerprint,record.state]);
        let (status, reason) = if reference.execution_evidence() {
            let attempt = self.attempt(reference).unwrap();
            let test = self.cases[&attempt.case];
            if !attempt.matches_build(&self.state.build) || self.state.build.trim().is_empty() {
                (Status::Stale,format!("{label} was recorded for another or unverified build"))
            } else if !self.in_scope(attempt, graph) || !self.environment_unchanged(attempt, graph) {
                (Status::Stale,format!("{label} does not match the current environment or device scope"))
            } else if changed || !attempt.matches_case(test) || test.needs_retest || !test.ready() {
                (Status::Stale,format!("The test procedure or its requirement changed since {label}"))
            } else {
                let latest = self.attempts_of_case[&attempt.case].iter().rev().find(|entry| {
                    entry.matches_build(&self.state.build) && entry.matches_case(test)
                        && entry.dataset_id == attempt.dataset_id
                        && entry.environment_id() == attempt.environment_id()
                        && entry.device_id == attempt.device_id
                }).copied().unwrap_or(attempt);
                observation = json!([record.fingerprint,record.state,latest.id,latest.status,latest.at]);
                if latest.id != attempt.id && latest.status != Outcome::Fail {
                    (Status::Stale,format!("{label} was superseded by attempt {}",latest.id))
                } else {
                    match latest.status {
                        Outcome::Pass => (Status::Supported,format!("{label} passed for the target build")),
                        Outcome::Fail => (Status::Failed,format!("Attempt {} failed for the target build",latest.id)),
                        _ => (Status::Undeveloped,format!("{label} has no conclusive outcome")),
                    }
                }
            }
        } else if changed {
            (Status::Stale,format!("The linked record changed: {label}"))
        } else if matches!(reference.kind,RefKind::Document|RefKind::Deliverable) && !document_verified {
            (Status::Undeveloped,format!("QA Lead needs to verify {label}"))
        } else if reference.kind == RefKind::Defect && record.state["status"] != "closed" {
            (Status::Challenged,format!("Open defect linked: {label}"))
        } else if reference.kind == RefKind::Clarification && reference.requirement_id
            .and_then(|id|self.req(id)).is_some_and(|req| req.details.clarifications.iter()
                .any(|item| Some(item.content.id) == reference.id.parse().ok() &&
                     item.content.blocking && item.content.status != ClarificationStatus::Resolved))
        {
            (Status::Challenged,format!("Blocking clarification: {label}"))
        } else {
            (Status::Supported,String::new())
        };
        (status, reason, observation)
    }

    fn in_scope(&self, attempt: &Attempt, graph: &Graph) -> bool {
        graph.environment_id.as_deref().is_none_or(|id| attempt.environment_id() == Some(id))
            && graph.device_id.as_deref().is_none_or(|id| attempt.device_id.as_deref() == Some(id))
    }

    fn environment_unchanged(&self, attempt: &Attempt, graph: &Graph) -> bool {
        if graph.environment_id.is_none() && graph.device_id.is_none() { return true; }
        let mut input = json!({});
        if let Some(id) = &graph.environment_id { input["environmentId"]=json!(id); }
        if let Some(id) = &graph.device_id { input["deviceId"]=json!(id); }
        self.state.environment_snapshot(&input).is_ok_and(|(current,_)| {
            let Some(expected)=current else { return false; };
            let Some(recorded)=attempt.environment.as_ref() else { return false; };
            expected.as_object().is_some_and(|fields| fields.iter().all(|(field,value)| recorded[field] == *value))
        })
    }

    pub fn matching_defects(&self, node: &Node, graph: &Graph) -> Vec<V> {
        let mut found=HashSet::new();
        let mut matched=Vec::new();
        for case in node.refs.iter().filter_map(|reference| self.resolve(reference)).flat_map(|record|record.cases) {
            for defect in self.defects_of_case.get(&case).into_iter().flatten() {
                if !found.insert(defect.id) { continue; }
                let target=json!(defect.detail.failure_target);
                if graph.environment_id.as_ref().is_some_and(|id|target["environmentId"].as_str()
                    .is_some_and(|actual|id!=actual))
                    || graph.device_id.as_ref().is_some_and(|id|target["deviceId"].as_str()
                    .is_some_and(|actual|id!=actual))
                {
                    continue;
                }
                matched.push(json!({
                    "id":defect.id,"title":defect.title,"status":defect.status,
                    "open":defect.status!=DefectStatus::Closed,
                    "history":defect.detail.history,"retest":defect.retest,
                }));
            }
        }
        matched.sort_by_key(|row| row["id"].as_u64());
        matched
    }

    pub fn snapshot_labels(&self, case: &AssuranceCase) -> BTreeMap<String, Vec<V>> {
        case.graph.nodes.iter().filter(|node|!node.refs.is_empty()).map(|node| {
            let refs = node.refs.iter().map(|reference| {
                let item = self.resolve(reference);
                json!({"ref":reference,"title":item.as_ref().map(|row|&row.title),
                    "state":item.as_ref().map(|row|&row.state),"fingerprint":item.as_ref().map(|row|&row.fingerprint)})
            }).collect();
            (node.id.clone(),refs)
        }).collect()
    }
}
