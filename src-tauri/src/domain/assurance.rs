use super::{digest, field, model::State, Result, V};
use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use serde_json::json;
use std::collections::{BTreeMap, HashSet};
use uuid::Uuid;

mod assess;
mod graph;
mod sources;

const MAX_CASES: usize = 40;
const MAX_NODES: usize = 160;
const MAX_EDGES: usize = 320;
const MAX_EVENTS: usize = 250;
const MAX_SNAPSHOTS: usize = 24;

#[derive(Default, Deserialize, Serialize)]
#[serde(default, rename_all = "camelCase")]
pub(super) struct AssuranceState {
    cases: Vec<AssuranceCase>,
    #[serde(skip_serializing_if = "Option::is_none")]
    gate: Option<Gate>,
}

impl AssuranceState {
    pub(super) fn is_empty(&self) -> bool {
        self.cases.is_empty() && self.gate.is_none()
    }
}

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
struct Gate {
    case_ids: Vec<String>,
}

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
struct AssuranceCase {
    id: String,
    #[serde(flatten)]
    graph: Graph,
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    archived: bool,
    #[serde(default)]
    history: Vec<History>,
    #[serde(default)]
    comments: Vec<Comment>,
    #[serde(default)]
    approvals: Vec<Review>,
    #[serde(default)]
    objections: Vec<Objection>,
    #[serde(default)]
    acceptances: Vec<Acceptance>,
    #[serde(default)]
    snapshots: Vec<Snapshot>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    verifications: Vec<Review>,
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    counters: BTreeMap<Kind, usize>,
}

#[derive(Clone, Deserialize, Serialize, PartialEq)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct Graph {
    title: String,
    #[serde(default)]
    description: String,
    root_id: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    environment_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    device_id: Option<String>,
    nodes: Vec<Node>,
    edges: Vec<Edge>,
}

#[derive(Clone, Deserialize, Serialize, PartialEq)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct Node {
    id: String,
    #[serde(default)]
    code: String,
    kind: Kind,
    title: String,
    #[serde(default)]
    description: String,
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    undeveloped: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    x: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    y: Option<f64>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    refs: Vec<Reference>,
}

#[derive(Clone, Copy, Debug, Deserialize, Serialize, Eq, Hash, Ord, PartialEq, PartialOrd)]
enum Kind {
    Goal,
    Strategy,
    Solution,
    Context,
    Assumption,
    Justification,
}

impl Kind {
    fn prefix(self) -> &'static str {
        match self {
            Self::Goal => "G",
            Self::Strategy => "S",
            Self::Solution => "Sn",
            Self::Context => "C",
            Self::Assumption => "A",
            Self::Justification => "J",
        }
    }
}

#[derive(Clone, Deserialize, Serialize, Eq, PartialEq)]
#[serde(deny_unknown_fields)]
struct Edge {
    from: String,
    to: String,
    kind: Relation,
}

#[derive(Clone, Copy, Debug, Deserialize, Serialize, Eq, Hash, PartialEq)]
enum Relation {
    SupportedBy,
    InContextOf,
}

#[derive(Clone, Deserialize, Serialize, Eq, PartialEq)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct Reference {
    kind: RefKind,
    id: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    requirement_id: Option<usize>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    revision: Option<u64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    attachment_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    expected: Option<String>,
}

impl Reference {
    fn same_source(&self, other: &Self) -> bool {
        self.kind == other.kind
            && self.id == other.id
            && self.requirement_id == other.requirement_id
            && self.revision == other.revision
            && self.attachment_id == other.attachment_id
    }

    fn numeric(&self) -> Option<usize> {
        self.id.parse().ok()
    }

    fn execution_evidence(&self) -> bool {
        matches!(self.kind, RefKind::Attempt | RefKind::Evidence)
    }
}

#[derive(Clone, Copy, Debug, Deserialize, Serialize, Eq, PartialEq)]
#[serde(rename_all = "camelCase")]
enum RefKind {
    Requirement,
    Criterion,
    Risk,
    Case,
    Attempt,
    Evidence,
    Document,
    Defect,
    Environment,
    Device,
    Planning,
    Assumption,
    Clarification,
    Deliverable,
    ExitCriterion,
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Comment {
    id: String,
    node_id: String,
    actor: String,
    at: String,
    text: String,
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Review {
    id: String,
    node_id: String,
    actor: String,
    at: String,
    text: String,
    fingerprint: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    invalidated_at: Option<String>,
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Acceptance {
    #[serde(flatten)]
    review: Review,
    until: String,
    #[serde(default)]
    endorsements: Vec<Comment>,
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Objection {
    id: String,
    node_id: String,
    actor: String,
    at: String,
    text: String,
    #[serde(default)]
    replies: Vec<Comment>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    resolution: Option<Comment>,
}

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct History {
    at: String,
    actor: String,
    action: String,
    detail: String,
}

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Snapshot {
    id: String,
    label: String,
    at: String,
    build: String,
    revision: u64,
    graph: Graph,
    summary: V,
    approvals: Vec<Review>,
    acceptances: Vec<Acceptance>,
    objections: Vec<Objection>,
    comments: Vec<Comment>,
    sources: BTreeMap<String, Vec<V>>,
}

fn uuid(value: &str) -> bool {
    Uuid::parse_str(value).is_ok_and(|id| !id.is_nil() && id.to_string() == value)
}

fn valid_node_id(value: &str) -> bool {
    // The current editor uses UUIDs. Human-readable coded IDs are also stable
    // when importing a new in-memory draft.
    uuid(value) || ["Sn", "G", "S", "C", "A", "J"].iter().any(|prefix| {
        value.strip_prefix(prefix).is_some_and(|digits| {
            !digits.is_empty() && digits.len() <= 8 && digits.bytes().all(|b| b.is_ascii_digit())
        })
    })
}

fn make_id() -> String {
    Uuid::new_v4().to_string()
}

fn trim_text(text: &mut String, name: &str, maximum: usize, required: bool) -> Result<()> {
    *text = text.trim().to_owned();
    if text.len() > maximum || required && text.is_empty()
        || text.chars().any(|c| c.is_control() && !matches!(c, '\n' | '\r' | '\t'))
    {
        return Err(format!("{name} must {}", if required {
            format!("contain 1 to {maximum} UTF-8 bytes")
        } else {
            format!("contain at most {maximum} UTF-8 bytes")
        }));
    }
    Ok(())
}

fn input_text(data: &V, key: &str, maximum: usize) -> Result<String> {
    let mut text = field(data, key)?.to_owned();
    trim_text(&mut text, key, maximum, true)?;
    Ok(text)
}

fn timestamp(at: DateTime<Utc>) -> String {
    at.to_rfc3339()
}

impl AssuranceCase {
    fn new(id: String, graph: Graph, counters: BTreeMap<Kind, usize>) -> Self {
        Self {
            id, graph, counters, archived: false, history: vec![], comments: vec![],
            approvals: vec![], objections: vec![], acceptances: vec![], snapshots: vec![],
            verifications: vec![],
        }
    }

    fn log(&mut self, actor: &str, action: &str, detail: String, at: DateTime<Utc>) -> Result<()> {
        if self.history.len() >= MAX_EVENTS {
            return Err("This assurance case reached its history limit. Reuse its argument in a new case.".into());
        }
        self.history.push(History {
            at: timestamp(at), actor: actor.into(), action: action.into(), detail,
        });
        Ok(())
    }

    fn node(&self, id: &str) -> Result<&Node> {
        self.graph.nodes.iter().find(|node| node.id == id)
            .ok_or_else(|| "Choose a node in this assurance case".into())
    }
}

impl State {
    pub(super) fn edit_assurance(&mut self, data: &V) -> Result<()> {
        let actor = field(data, "actor")?;
        let role = field(data, "actorRole")?;
        let action = field(data, "action")?;
        let at = Utc::now();
        let lead = matches!(role, "personal" | "lead");
        let tester = lead || role == "tester";
        let permitted = match action {
            "save" | "refresh" | "object" | "respond" => tester,
            "comment" => tester || role == "developer",
            "approve" | "resolve" | "verifyEvidence" | "accept" | "freeze" | "archive" | "policy" => lead,
            "endorse" => role == "pm" || role == "personal",
            _ => false,
        };
        if !permitted {
            return Err("Your project role cannot perform this assurance action".into());
        }
        if action == "policy" {
            return self.change_assurance_policy(data);
        }

        let case_id = field(data, "caseId")?;
        if !uuid(case_id) {
            return Err("Expected a valid assurance case identifier".into());
        }
        let source = sources::Index::new(self);
        let position = self.assurance.cases.iter().position(|case| case.id == case_id);

        if action == "save" {
            let mut draft = Graph::deserialize(&data["draft"]).map_err(|_| "Invalid assurance graph")?;
            let existing = position.map(|i| &self.assurance.cases[i]);
            let mut counters = existing.map(|case| case.counters.clone()).unwrap_or_default();
            validate_graph(&source, existing, &mut draft, &mut counters)?;
            if let Some(i) = position {
                let case = &mut self.assurance.cases[i];
                if case.archived { return Err("Restore the assurance case before making changes".into()); }
                if case.graph != draft {
                    let detail = change_description(&case.graph, &draft);
                    case.log(actor, action, detail, at)?;
                    case.graph = draft;
                    case.counters = counters;
                }
            } else {
                if self.assurance.cases.len() >= MAX_CASES {
                    return Err("This project reached its assurance case limit".into());
                }
                let mut case = AssuranceCase::new(case_id.into(), draft, counters);
                case.log(actor, action, "Created draft argument".into(), at)?;
                self.assurance.cases.push(case);
            }
            return Ok(());
        }

        let index = position.ok_or("Unknown assurance case")?;
        let current = &self.assurance.cases[index];
        if current.archived && action != "archive" {
            return Err("Restore the assurance case before making changes".into());
        }
        if action == "archive" {
            let archived = data["archived"].as_bool().unwrap_or(true);
            let case = &mut self.assurance.cases[index];
            if case.archived != archived {
                case.log(actor, action, if archived { "Archived" } else { "Restored" }.into(), at)?;
                case.archived = archived;
            }
            return Ok(());
        }
        if action == "freeze" {
            let label = input_text(data, "label", 256)?;
            if current.snapshots.len() >= MAX_SNAPSHOTS {
                return Err("This assurance case reached its snapshot limit".into());
            }
            let assessment = assess::evaluate(&source, current, at);
            let snapshot = Snapshot {
                id: make_id(), label: label.clone(), at: timestamp(at), build: self.build.clone(),
                revision: self.revision, graph: current.graph.clone(), summary: json!(assessment.summary),
                approvals: current.approvals.clone(), acceptances: current.acceptances.clone(),
                objections: current.objections.clone(), comments: current.comments.clone(),
                sources: source.snapshot_labels(current),
            };
            let case = &mut self.assurance.cases[index];
            case.log(actor, action, label, at)?;
            case.snapshots.push(snapshot);
            return Ok(());
        }

        // Replies and resolutions bind to the objection's original node.
        let node_id = if matches!(action, "respond" | "resolve") && data["nodeId"].is_null() {
            let objection_id = field(data, "objectionId")?;
            current.objections.iter().find(|item| item.id == objection_id).map(|item| item.node_id.as_str())
                .ok_or("Unknown objection")?
        } else { field(data, "nodeId")? };
        let node_id = current.node(node_id)?.id.clone();

        if action == "refresh" {
            let mut refs = current.node(&node_id)?.refs.clone();
            for reference in &mut refs {
                source.stamp(reference)?;
            }
            let case = &mut self.assurance.cases[index];
            case.log(actor, action, node_id.clone(), at)?;
            case.graph.nodes.iter_mut().find(|node| node.id == node_id).unwrap().refs = refs;
            return Ok(());
        }

        let text = if matches!(action, "approve" | "verifyEvidence" | "endorse") && data["text"].is_null() {
            action_text(action).to_owned()
        } else { input_text(data, "text", 4096)? };
        let comment = || Comment {
            id: make_id(), node_id: node_id.clone(), actor: actor.into(), at: timestamp(at), text: text.clone(),
        };
        let review = |fingerprint: String| Review {
            id: make_id(), node_id: node_id.clone(), actor: actor.into(), at: timestamp(at), text: text.clone(),
            fingerprint, invalidated_at: None,
        };

        let evaluated = assess::evaluate(&source, current, at);
        let node_summary = &evaluated.summary.nodes[&node_id];
        let fingerprint = evaluated.fingerprints[&node_id].clone();
        let acceptance_key = evaluated.acceptance_keys[&node_id].clone();
        let verified_key = if action == "verifyEvidence" {
            Some(source.document_fingerprint(current.node(&node_id)?, &current.graph)?)
        } else { None };
        let objection_idx = if matches!(action, "respond" | "resolve") {
            let objection_id = field(data, "objectionId")?;
            Some(current.objections.iter().position(|item|
                item.id == objection_id && item.node_id == node_id && item.resolution.is_none())
                .ok_or("Choose an open objection to this node")?)
        } else { None };
        let active_acceptance = current.acceptances.iter().rposition(|entry| {
            entry.review.node_id == node_id && assess::acceptance_current(entry, &acceptance_key, at)
        });
        let case = &mut self.assurance.cases[index];
        if case.history.len() >= MAX_EVENTS {
            return Err("This assurance case reached its history limit. Reuse its argument in a new case.".into());
        }
        match action {
            "comment" => case.comments.push(comment()),
            "object" => case.objections.push(Objection {
                id: make_id(), node_id: node_id.clone(), actor: actor.into(), at: timestamp(at), text,
                replies: vec![], resolution: None,
            }),
            "respond" => case.objections[objection_idx.unwrap()].replies.push(comment()),
            "resolve" => case.objections[objection_idx.unwrap()].resolution = Some(comment()),
            "approve" => {
                if !matches!(node_summary.status, assess::Status::Supported | assess::Status::Accepted) {
                    return Err("Resolve this branch's gaps or record an acceptance before approval".into());
                }
                case.approvals.push(review(fingerprint));
            }
            "verifyEvidence" => case.verifications.push(review(verified_key.unwrap())),
            "accept" => {
                if !matches!(node_summary.status, assess::Status::Failed | assess::Status::Challenged |
                    assess::Status::Stale | assess::Status::Undeveloped) {
                    return Err("Select an unresolved assurance gap".into());
                }
                let expiry = DateTime::parse_from_rfc3339(field(data,"until")?)
                    .map_err(|_| "Enter a valid acceptance expiration")?;
                if expiry <= at { return Err("Acceptance must have a future expiration".into()); }
                case.acceptances.push(Acceptance {
                    review: review(acceptance_key), until: expiry.to_rfc3339(), endorsements: vec![],
                });
            }
            "endorse" => {
                let i = active_acceptance.ok_or("Choose a current risk acceptance to endorse")?;
                if case.acceptances[i].endorsements.iter().any(|entry| entry.actor == actor) {
                    return Err("This reviewer already endorsed the acceptance".into());
                }
                case.acceptances[i].endorsements.push(comment());
            }
            _ => return Err("Unknown assurance action".into()),
        }
        case.log(actor, action, node_id, at)
    }

    fn change_assurance_policy(&mut self, data: &V) -> Result<()> {
        let case_ids = Vec::<String>::deserialize(&data["caseIds"]).map_err(|_| "Choose assurance cases for the gate")?;
        let mut unique = HashSet::new();
        if case_ids.len() > MAX_CASES || case_ids.iter().any(|id|
            !unique.insert(id) || !self.assurance.cases.iter().any(|case| case.id == *id && !case.archived)) {
            return Err("Choose distinct, active assurance cases for the gate".into());
        }
        self.assurance.gate = (!case_ids.is_empty()).then_some(Gate { case_ids });
        Ok(())
    }
}

fn action_text(action: &str) -> &'static str {
    match action {
        "approve" => "Reviewed argument and evidence",
        "verifyEvidence" => "Reviewed document evidence",
        _ => "Endorsed risk acceptance",
    }
}

fn validate_graph(
    source: &sources::Index<'_>, previous: Option<&AssuranceCase>, graph: &mut Graph,
    counters: &mut BTreeMap<Kind, usize>,
) -> Result<()> {
    trim_text(&mut graph.title, "Case title", 256, true)?;
    trim_text(&mut graph.description, "Case description", 4096, false)?;
    if graph.nodes.is_empty() || graph.nodes.len() > MAX_NODES || graph.edges.len() > MAX_EDGES {
        return Err(format!("Use up to {MAX_NODES} nodes and {MAX_EDGES} edges in an assurance case"));
    }
    source.validate_scope(graph)?;
    let mut ids = HashSet::new();
    for node in &mut graph.nodes {
        if !valid_node_id(&node.id) || !ids.insert(node.id.clone()) {
            return Err("Expected valid and distinct assurance node IDs".into());
        }
        trim_text(&mut node.title, "Node title", 256, true)?;
        trim_text(&mut node.description, "Node description", 4096, false)?;
        if [node.x, node.y].into_iter().flatten().any(|value| !value.is_finite() || value.abs() > 1_000_000.0) {
            return Err("Node position is outside the editor bounds".into());
        }
        let existing = previous.and_then(|case| case.graph.nodes.iter().find(|entry| entry.id == node.id));
        let code = existing.filter(|entry| entry.kind == node.kind).map(|entry| entry.code.clone());
        node.code = code.filter(|code| !code.is_empty()).unwrap_or_else(|| {
            let last = counters.entry(node.kind).or_default();
            *last += 1;
            format!("{}{last}", node.kind.prefix())
        });
        if node.refs.len() > 24 { return Err("A node can reference up to 24 sources".into()); }
        let mut bound = Vec::<Reference>::new();
        for reference in &mut node.refs {
            source.validate_ref_shape(reference)?;
            if reference.execution_evidence() && reference.revision.is_none() {
                reference.revision = Some(source.revision());
            }
            if bound.iter().any(|other| reference.same_source(other)) {
                return Err("Link each source only once per assurance node".into());
            }
            if let Some(known) = existing.and_then(|entry| entry.refs.iter().find(|other| reference.same_source(other))) {
                reference.expected.clone_from(&known.expected);
            } else {
                source.stamp(reference)?;
            }
            bound.push(reference.clone());
        }
    }
    graph::validate_edges(graph)
}

fn change_description(before: &Graph, after: &Graph) -> String {
    let changed_nodes = after.nodes.iter().filter(|node| {
        before.nodes.iter().find(|old| old.id == node.id) != Some(*node)
    }).count();
    let removed_nodes = before.nodes.iter().filter(|node| {
        !after.nodes.iter().any(|new| new.id == node.id)
    }).count();
    format!("Updated argument · {changed_nodes} nodes changed or added, {removed_nodes} removed · {} links", after.edges.len())
}

fn reference_fingerprint(value: &V) -> String {
    digest(&value.to_string())
}
