use super::{digest, json, sources::Index, AssuranceCase, Kind, Node, Reference, RefKind, Review, State, V};
use chrono::{DateTime, Utc};
use serde::Serialize;
use std::collections::{BTreeMap, HashMap, HashSet};

#[derive(Clone, Copy, Debug, PartialEq, Serialize)]
#[serde(rename_all = "PascalCase")]
pub(super) enum Status {
    Failed,
    Challenged,
    Stale,
    Undeveloped,
    Supported,
    Accepted,
}

impl Status {
    fn rank(self) -> u8 {
        match self {
            Self::Failed => 0,
            Self::Challenged => 1,
            Self::Stale => 2,
            Self::Undeveloped => 3,
            Self::Accepted => 4,
            Self::Supported => 5,
        }
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct NodeSummary {
    pub(super) status: Status,
    reason: String,
    approved: bool,
    warnings: Vec<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct CaseSummary {
    id: String,
    title: String,
    root_id: String,
    status: Status,
    gaps: usize,
    pub(super) nodes: BTreeMap<String, NodeSummary>,
    approved: bool,
    draft: bool,
    archived: bool,
}

pub(super) struct Evaluation {
    pub summary: CaseSummary,
    pub fingerprints: HashMap<String, String>,
    pub acceptance_keys: HashMap<String, String>,
}

pub(super) fn evaluate(index: &Index<'_>, case: &AssuranceCase, at: DateTime<Utc>) -> Evaluation {
    let mut memo = HashMap::<String, (Status, String, Vec<String>)>::new();
    let mut pending = HashSet::new();
    for node in &case.graph.nodes {
        evaluate_node(index, case, node, at, &mut memo, &mut pending);
    }
    let mut reachable = HashSet::new();
    let mut queue = vec![case.graph.root_id.as_str()];
    while let Some(id) = queue.pop() {
        if !reachable.insert(id.to_owned()) { continue; }
        queue.extend(case.graph.edges.iter().filter(|edge| edge.from == id).map(|edge| edge.to.as_str()));
    }
    for node in &case.graph.nodes {
        if !reachable.contains(&node.id) {
            if let Some((status, reason, _)) = memo.get_mut(&node.id) {
                if *status == Status::Supported || *status == Status::Accepted {
                    *status = Status::Undeveloped;
                    *reason = "Element is not connected to the main Goal".into();
                }
            }
        }
    }
    let mut fingerprints = HashMap::new();
    let mut acceptance_keys = HashMap::new();
    let mut nodes = BTreeMap::new();
    for node in &case.graph.nodes {
        let (mut status, mut reason, mut warnings) = memo.get(&node.id).cloned().unwrap_or_else(|| {
            (Status::Undeveloped, "Element has not been assessed".into(), vec![])
        });
        let acceptance_key = acceptance_key(index, case, node);
        acceptance_keys.insert(node.id.clone(), acceptance_key.clone());
        if status != Status::Supported && current_acceptance(case, &node.id, &acceptance_key, at).is_some() {
            status = Status::Accepted;
            reason = "A current QA Lead acceptance is active until its recorded expiry".into();
            warnings.push("Accepted gap · review the owner, reason, and expiry before release".into());
        }
        let fingerprint = node_fingerprint(index, case, node, &memo, &acceptance_key);
        fingerprints.insert(node.id.clone(), fingerprint.clone());
        let approved = active_review(&case.approvals, &node.id, &fingerprint).is_some();
        nodes.insert(node.id.clone(), NodeSummary { status, reason, approved, warnings });
    }
    let root = nodes.get(&case.graph.root_id);
    let status = root.map_or(Status::Undeveloped, |entry| entry.status);
    let gaps = nodes.values().filter(|node| node.status != Status::Supported).count();
    let approved = root.is_some_and(|node| node.approved);
    Evaluation {
        summary: CaseSummary {
            id: case.id.clone(), title: case.graph.title.clone(), root_id: case.graph.root_id.clone(),
            status, gaps, nodes, approved, draft: !approved, archived: case.archived,
        },
        fingerprints,
        acceptance_keys,
    }
}

fn evaluate_node(
    index: &Index<'_>, case: &AssuranceCase, node: &Node, at: DateTime<Utc>,
    memo: &mut HashMap<String, (Status, String, Vec<String>)>, pending: &mut HashSet<String>,
) -> (Status, String, Vec<String>) {
    if let Some(value) = memo.get(&node.id) { return value.clone(); }
    if !pending.insert(node.id.clone()) {
        return (Status::Undeveloped, "A circular relationship prevents assessment".into(), vec![]);
    }
    let mut observations = Vec::<(Status, String)>::new();
    let mut warnings = Vec::new();
    let mut supported = case.graph.edges.iter().filter(|edge| edge.from == node.id && edge.kind == super::Relation::SupportedBy)
        .filter_map(|edge| case.graph.nodes.iter().find(|child| child.id == edge.to))
        .map(|child| evaluate_node(index, case, child, at, memo, pending)).collect::<Vec<_>>();
    let has_support = !supported.is_empty();
    for (status, reason, _) in supported.drain(..) {
        observations.push((status, reason));
    }
    for reference in &node.refs {
        if let Some(resolved) = index.resolve(reference) {
            let verified = case.verifications.iter().any(|review| {
                review.node_id == node.id && review.fingerprint == document_fingerprint_for(index, node, &case.graph).unwrap_or_default()
                    && review.invalidated_at.is_none()
            });
            let (status, reason, _) = index.evaluate_reference(reference, &case.graph, verified);
            if !reason.is_empty() { observations.push((status, reason)); }
            else if reference.kind == RefKind::Requirement || reference.kind == RefKind::Criterion || reference.kind == RefKind::Risk {
                warnings.push(format!("Source linked: {}", resolved.title));
            }
        } else {
            observations.push((Status::Stale, format!("Linked {} source is missing or no longer available", reference_kind_label(reference))));
        }
    }
    for defect in index.matching_defects(node, &case.graph) {
        if defect["open"] == true {
            observations.push((Status::Challenged, format!("Open defect linked: {}", defect["title"].as_str().unwrap_or("Defect"))));
        }
    }
    for objection in case.objections.iter().filter(|entry| entry.node_id == node.id && entry.resolution.is_none()) {
        observations.push((Status::Challenged, format!("Open challenge: {}", objection.text)));
    }
    let mut has_context = false;
    for edge in case.graph.edges.iter().filter(|edge| edge.from == node.id && edge.kind == super::Relation::InContextOf) {
        if let Some(context) = case.graph.nodes.iter().find(|candidate| candidate.id == edge.to) {
            has_context = true;
            let (status, reason, _) = evaluate_node(index, case, context, at, memo, pending);
            if status != Status::Supported && status != Status::Accepted {
                observations.push((status, if reason.is_empty() { format!("{} is not established", context.kind.label()) } else { reason }));
            }
        }
    }
    if node.undeveloped {
        observations.push((Status::Undeveloped, "This element is explicitly marked undeveloped".into()));
    }
    if node.kind == Kind::Goal && vague_claim(&node.title) {
        warnings.push("Claim wording may be difficult to verify. Add a measurable outcome, condition, or boundary.".into());
    }
    let has_evidence_ref = node.refs.iter().any(|reference| matches!(reference.kind, RefKind::Attempt | RefKind::Evidence | RefKind::Document | RefKind::Deliverable));
    match node.kind {
        Kind::Goal | Kind::Strategy => {
            if !has_support {
                observations.push((Status::Undeveloped, if node.kind == Kind::Goal {
                    "Goal has no SupportedBy argument".into()
                } else { "Strategy has no sub-goals".into() }));
            }
            if node.kind == Kind::Goal && node.id == case.graph.root_id && !has_context && case.graph.environment_id.is_none() {
                warnings.push("Root claim has no build or environment context".into());
            }
        }
        Kind::Solution => {
            if !has_evidence_ref {
                observations.push((Status::Undeveloped, "Solution has no linked execution result or document".into()));
            }
        }
        Kind::Context => {
            if node.refs.is_empty() && node.description.trim().is_empty() {
                observations.push((Status::Undeveloped, "Context needs a build, environment, device, or description".into()));
            }
        }
        Kind::Assumption => {
            if node.description.trim().is_empty() {
                observations.push((Status::Undeveloped, "Assumption needs a reason and a way to validate it".into()));
            } else {
                warnings.push("Assumption is stated but still requires human review".into());
            }
        }
        Kind::Justification => {
            if node.description.trim().is_empty() {
                observations.push((Status::Undeveloped, "Justification needs a rationale".into()));
            }
        }
    }
    pending.remove(&node.id);
    let worst = observations.iter().min_by_key(|(status, _)| status.rank());
    let (mut status, mut reason) = worst.cloned().unwrap_or((Status::Supported, "All linked support is current".into()));
    if status != Status::Supported && current_acceptance(case, &node.id, &acceptance_key(index, case, node), at).is_some() {
        status = Status::Accepted;
        reason = "A current QA Lead acceptance is active until its recorded expiry".into();
        warnings.push("Accepted gap · review the owner, reason, and expiry before release".into());
    }
    let value = (status, reason, warnings);
    memo.insert(node.id.clone(), value.clone());
    value
}

fn reference_kind_label(reference: &Reference) -> &'static str {
    match reference.kind {
        RefKind::Requirement => "requirement",
        RefKind::Criterion => "acceptance criterion",
        RefKind::Risk => "risk",
        RefKind::Case => "test case",
        RefKind::Attempt => "attempt",
        RefKind::Evidence => "evidence",
        RefKind::Document => "document",
        RefKind::Defect => "defect",
        RefKind::Environment => "environment",
        RefKind::Device => "device",
        RefKind::Planning => "planning",
        RefKind::Assumption => "assumption",
        RefKind::Clarification => "clarification",
        RefKind::Deliverable => "deliverable",
        RefKind::ExitCriterion => "exit criterion",
    }
}

fn vague_claim(title: &str) -> bool {
    let value = title.to_lowercase();
    ["fast", "quick", "easy", "secure", "safe", "robust", "reliable", "appropriate", "seamless", "user-friendly", "cepat", "mudah", "aman", "sesuai", "andal", "optimal"]
        .iter().any(|word| value.split(|character: char| !character.is_alphanumeric()).any(|part| part == *word))
}

fn document_fingerprint_for(index: &Index<'_>, node: &Node, graph: &super::Graph) -> Option<String> {
    index.document_fingerprint(node, graph).ok()
}

fn acceptance_key(index: &Index<'_>, case: &AssuranceCase, node: &Node) -> String {
    fn branch(index: &Index<'_>, case: &AssuranceCase, id: &str, seen: &mut HashSet<String>) -> Vec<V> {
        if !seen.insert(id.to_owned()) { return Vec::new(); }
        let Some(node) = case.graph.nodes.iter().find(|candidate| candidate.id == id) else { return Vec::new() };
        let refs = node.refs.iter().map(|reference| {
            let state = index.resolve(reference).map(|resolved| json!([resolved.fingerprint,resolved.state]));
            json!([reference,state])
        }).collect::<Vec<_>>();
        let edges = case.graph.edges.iter().filter(|edge| edge.from == id).collect::<Vec<_>>();
        let incoming = case.graph.edges.iter().filter(|edge| edge.to == id).collect::<Vec<_>>();
        let mut rows = vec![json!([node, refs, incoming, edges])];
        for edge in edges { rows.extend(branch(index, case, &edge.to, seen)); }
        rows
    }
    let mut seen = HashSet::new();
    let nodes = branch(index, case, &node.id, &mut seen);
    hash(&json!([index.state.build,index.state.revision,&case.graph.title,&case.graph.description,
        &case.graph.environment_id,&case.graph.device_id,nodes]).to_string())
}

fn node_fingerprint(index: &Index<'_>, case: &AssuranceCase, node: &Node,
    memo: &HashMap<String, (Status, String, Vec<String>)>, acceptance_key: &str) -> String {
    let children = case.graph.edges.iter().filter(|edge| edge.from == node.id).map(|edge| {
        let status = memo.get(&edge.to).map(|entry| entry.0);
        json!([edge,status])
    }).collect::<Vec<_>>();
    let refs = node.refs.iter().map(|reference| json!([reference,index.resolve(reference).map(|row| row.fingerprint)])).collect::<Vec<_>>();
    hash(&json!([acceptance_key,memo.get(&node.id),children,refs]).to_string())
}

fn hash(value: &str) -> String { digest(value) }

fn active_review<'a>(reviews: &'a [Review], node_id: &str, fingerprint: &str) -> Option<&'a Review> {
    reviews.iter().rev().find(|review| review.node_id == node_id && review.fingerprint == fingerprint && review.invalidated_at.is_none())
}

fn current_acceptance<'a>(case: &'a AssuranceCase, node_id: &str, fingerprint: &str, at: DateTime<Utc>) -> Option<&'a super::Acceptance> {
    case.acceptances.iter().rev().find(|acceptance| {
        acceptance.review.node_id == node_id && acceptance.review.fingerprint == fingerprint
            && acceptance.review.invalidated_at.is_none()
            && DateTime::parse_from_rfc3339(&acceptance.until).is_ok_and(|until| until.with_timezone(&Utc) > at)
    })
}

pub(super) fn acceptance_current(acceptance: &super::Acceptance, fingerprint: &str, at: DateTime<Utc>) -> bool {
    acceptance.review.fingerprint == fingerprint && acceptance.review.invalidated_at.is_none()
        && DateTime::parse_from_rfc3339(&acceptance.until).is_ok_and(|until| until.with_timezone(&Utc) > at)
}

impl State {
    pub(in crate::domain) fn assurance_summary(&self, at: DateTime<Utc>) -> V {
        let index = Index::new(self);
        let cases: Vec<_> = self.assurance.cases.iter().map(|case| evaluate(&index, case, at)).collect();
        let summaries: Vec<_> = cases.iter().map(|entry| json!(entry.summary)).collect();
        let required = self.assurance.gate.as_ref().map(|gate| gate.case_ids.clone()).unwrap_or_default();
        let gate_rows: Vec<_> = required.iter().filter_map(|id| cases.iter().find(|entry| entry.summary.id == *id)).collect();
        let missing = required.len() != gate_rows.len();
        let passed = !missing && !gate_rows.is_empty() && gate_rows.iter().all(|entry| {
            entry.summary.status == Status::Supported && entry.summary.approved && !entry.summary.archived
        });
        let reason = if required.is_empty() {
            "Assurance Case is informational; no release cases are selected".to_owned()
        } else if missing {
            "A required assurance case is missing".to_owned()
        } else if gate_rows.iter().any(|entry| entry.summary.archived) {
            "A selected assurance case is archived; restore it or remove it from the release gate".to_owned()
        } else if passed {
            "All selected assurance cases are Supported and approved".to_owned()
        } else {
            "Every selected case must be Supported and have a current QA Lead approval".to_owned()
        };
        json!({"cases":summaries,"gate":{"enabled":!required.is_empty(),"passed":passed,"reason":reason,"caseIds":required}})
    }

    pub(in crate::domain) fn assurance_gate_enabled(&self) -> bool {
        self.assurance.gate.as_ref().is_some_and(|gate| !gate.case_ids.is_empty())
    }

    pub(in crate::domain) fn assurance_tracks_case(&self, id: &str) -> bool {
        self.assurance.cases.iter().any(|case| case.id == id)
    }

    pub(in crate::domain) fn invalidate_assurance_reviews(&mut self, at: DateTime<Utc>) {
        if self.assurance.cases.is_empty() { return; }
        let index = Index::new(self);
        let mut invalidations = Vec::new();
        for case in &self.assurance.cases {
            let evaluation = evaluate(&index, case, at);
            for review in &case.approvals {
                if review.invalidated_at.is_none() && evaluation.fingerprints.get(&review.node_id) != Some(&review.fingerprint) {
                    invalidations.push((case.id.clone(), review.id.clone()));
                }
            }
            for acceptance in &case.acceptances {
                if acceptance.review.invalidated_at.is_none() && evaluation.acceptance_keys.get(&acceptance.review.node_id) != Some(&acceptance.review.fingerprint) {
                    invalidations.push((case.id.clone(), acceptance.review.id.clone()));
                }
            }
        }
        let mut changed_cases = HashSet::new();
        for case in &mut self.assurance.cases {
            for review in case.approvals.iter_mut().chain(case.acceptances.iter_mut().map(|entry| &mut entry.review)) {
                if invalidations.iter().any(|(case_id,id)| case_id == &case.id && id == &review.id) {
                    review.invalidated_at = Some(at.to_rfc3339());
                    changed_cases.insert(case.id.clone());
                }
            }
        }
        for case in &mut self.assurance.cases {
            if changed_cases.contains(&case.id) && case.history.len() < super::MAX_EVENTS {
                case.history.push(super::History {
                    at: at.to_rfc3339(), actor: "System".into(), action: "review-invalidated".into(),
                    detail: "A linked claim or source changed; approval or acceptance must be reviewed again".into(),
                });
            }
        }
    }
}

impl Kind { fn label(self) -> &'static str { match self {
    Kind::Goal => "Goal", Kind::Strategy => "Strategy", Kind::Solution => "Solution",
    Kind::Context => "Context", Kind::Assumption => "Assumption", Kind::Justification => "Justification",
} } }

#[cfg(test)]
mod tests {
    use super::*;
    use crate::domain::model::{Attempt, Case, CaseDetails, Gate, Requirement, Status as Outcome};
    use chrono::Duration;
    use uuid::Uuid;

    fn sample() -> (State, AssuranceCase) {
        let mut state = State { revision:1, build:"build-1".into(), ..State::default() };
        let mut requirement = Requirement::default();
        requirement.id = 1;
        requirement.details.title = "Signed-in checkout".into();
        state.requirements.push(requirement);
        state.cases.push(Case {
            needs_retest:false, id:1, req:1, title:"Checkout completes".into(),
            expected:"Order receipt appears".into(), key:"TC-001".into(), gate:Gate::Mandatory,
            details:CaseDetails::default(),
        });
        state.attempts.push(Attempt {
            build:"build-1".into(), case_version:Some(1), dataset_id:None, duration_ms:None,
            environment:None, device_id:None, run_id:None, import_receipt:None, report_job:None,
            outcome_reason:None, steps:vec![], corrections:vec![], attachments:vec![], id:1, case:1,
            at:Utc::now().to_rfc3339(), source:crate::domain::model::Source::Manual,
            category:None, status:Outcome::Pass, evidence:"Order receipt matched".into(), samples:vec![],
            k6:None, retry_of:None,
        });
        let mut reference = Reference {
            kind:RefKind::Attempt, id:"1".into(), requirement_id:None, revision:Some(1),
            attachment_id:None, expected:None,
        };
        Index::new(&state).stamp(&mut reference).unwrap();
        let root = Node { id:"root".into(), code:"G1".into(), kind:Kind::Goal, title:"Checkout is ready".into(),
            description:"The release checkout journey is ready for the selected build.".into(), undeveloped:false,
            x:None,y:None,refs:vec![] };
        let solution = Node { id:"proof".into(), code:"Sn1".into(), kind:Kind::Solution, title:"Passing checkout result".into(),
            description:"Current manual run for the target build.".into(), undeveloped:false,x:None,y:None,refs:vec![reference] };
        let graph = super::super::Graph {
            title:"Checkout release case".into(), description:"Checkout claim for build-1".into(), root_id:"root".into(),
            environment_id:None,device_id:None,nodes:vec![root,solution],
            edges:vec![super::super::Edge { from:"root".into(),to:"proof".into(),kind:super::super::Relation::SupportedBy }],
        };
        let case = AssuranceCase::new(Uuid::new_v4().to_string(),graph,BTreeMap::new());
        (state,case)
    }

    #[test]
    fn passed_evidence_supports_claim_and_new_failure_challenges_it() {
        let (mut state,case) = sample();
        let result = evaluate(&Index::new(&state),&case,Utc::now());
        assert_eq!(result.summary.nodes["proof"].status,Status::Supported);
        assert_eq!(result.summary.status,Status::Supported);
        state.attempts.push(Attempt {
            build:"build-1".into(),case_version:Some(1),dataset_id:None,duration_ms:None,environment:None,
            device_id:None,run_id:None,import_receipt:None,report_job:None,outcome_reason:None,steps:vec![],
            corrections:vec![],attachments:vec![],id:2,case:1,at:Utc::now().to_rfc3339(),
            source:crate::domain::model::Source::Manual,category:None,status:Outcome::Fail,
            evidence:"Receipt missing".into(),samples:vec![],k6:None,retry_of:None,
        });
        let failed = evaluate(&Index::new(&state),&case,Utc::now());
        assert_eq!(failed.summary.nodes["proof"].status,Status::Failed);
        assert_eq!(failed.summary.status,Status::Failed);
    }

    #[test]
    fn open_challenge_and_accepted_gap_propagate_to_parent() {
        let (state,mut case) = sample();
        case.objections.push(super::super::Objection {
            id:Uuid::new_v4().to_string(),node_id:"proof".into(),actor:"Developer".into(),
            at:Utc::now().to_rfc3339(),text:"The run used an outdated payment configuration".into(),
            replies:vec![],resolution:None,
        });
        let now = Utc::now();
        let challenged = evaluate(&Index::new(&state),&case,now);
        assert_eq!(challenged.summary.nodes["proof"].status,Status::Challenged);
        let key = challenged.acceptance_keys["proof"].clone();
        case.acceptances.push(super::super::Acceptance {
            review:Review { id:Uuid::new_v4().to_string(),node_id:"proof".into(),actor:"QA Lead".into(),
                at:now.to_rfc3339(),text:"Accepted for the hotfix window".into(),fingerprint:key,invalidated_at:None },
            until:(now+Duration::days(2)).to_rfc3339(),endorsements:vec![],
        });
        let accepted = evaluate(&Index::new(&state),&case,now);
        assert_eq!(accepted.summary.nodes["proof"].status,Status::Accepted);
        assert_eq!(accepted.summary.status,Status::Accepted);
    }

    #[test]
    fn build_change_marks_old_result_stale() {
        let (mut state,case) = sample();
        let result = evaluate(&Index::new(&state),&case,Utc::now());
        assert_eq!(result.summary.status,Status::Supported);
        state.build = "build-2".into();
        let stale = evaluate(&Index::new(&state),&case,Utc::now());
        assert_eq!(stale.summary.status,Status::Stale);
    }

    #[test]
    fn source_change_invalidates_branch_approval_and_records_history() {
        let (mut state,mut case) = sample();
        let at = Utc::now();
        let before = evaluate(&Index::new(&state),&case,at);
        case.approvals.push(Review {
            id:Uuid::new_v4().to_string(),node_id:"root".into(),actor:"QA Lead".into(),
            at:at.to_rfc3339(),text:"Reviewed for the target build".into(),
            fingerprint:before.fingerprints["root"].clone(),invalidated_at:None,
        });
        state.assurance.cases.push(case);
        state.attempts[0].evidence = "Changed proof".into();
        state.invalidate_assurance_reviews(at+Duration::seconds(1));
        let saved = &state.assurance.cases[0];
        assert!(saved.approvals[0].invalidated_at.is_some());
        assert!(saved.history.iter().any(|entry|entry.action=="review-invalidated"));
    }

    #[test]
    fn release_gate_is_optional_and_requires_current_root_approval() {
        let (mut state,case) = sample();
        let case_id = case.id.clone();
        state.assurance.cases.push(case);
        let informational = state.assurance_summary(Utc::now());
        assert_eq!(informational["gate"]["enabled"],false);
        assert_eq!(informational["gate"]["passed"],false);

        state.assurance.gate = Some(crate::domain::assurance::Gate { case_ids:vec![case_id] });
        let unapproved = state.assurance_summary(Utc::now());
        assert_eq!(unapproved["gate"]["enabled"],true);
        assert_eq!(unapproved["gate"]["passed"],false);

        let at = Utc::now();
        let result = evaluate(&Index::new(&state),&state.assurance.cases[0],at);
        assert_eq!(result.summary.status,Status::Supported);
        state.assurance.cases[0].approvals.push(Review {
            id:Uuid::new_v4().to_string(),node_id:"root".into(),actor:"QA Lead".into(),at:at.to_rfc3339(),
            text:"Reviewed for release".into(),fingerprint:result.fingerprints["root"].clone(),invalidated_at:None,
        });
        let approved = state.assurance_summary(at);
        assert_eq!(approved["gate"]["passed"],true);

        state.assurance.cases[0].archived = true;
        let archived = state.assurance_summary(at);
        assert_eq!(archived["gate"]["passed"],false);
        assert_eq!(archived["gate"]["reason"],"A selected assurance case is archived; restore it or remove it from the release gate");
    }

    #[test]
    fn developer_can_comment_but_cannot_edit_or_approve_the_argument() {
        let (mut state,case) = sample();
        let case_id = case.id.clone();
        state.assurance.cases.push(case);
        assert!(state.edit_assurance(&json!({
            "action":"comment","caseId":case_id,"nodeId":"root","actor":"Developer",
            "actorRole":"developer","text":"Please confirm the supported browser range"
        })).is_ok());
        let graph = serde_json::to_value(&state.assurance.cases[0].graph).unwrap();
        assert!(state.edit_assurance(&json!({
            "action":"save","caseId":case_id,"draft":graph,"actor":"Developer","actorRole":"developer"
        })).is_err());
        assert!(state.edit_assurance(&json!({
            "action":"approve","caseId":case_id,"nodeId":"root","actor":"Tester","actorRole":"tester"
        })).is_err());
        assert_eq!(state.assurance.cases[0].comments.len(),1);
        assert!(state.assurance.cases[0].approvals.is_empty());
    }
}
