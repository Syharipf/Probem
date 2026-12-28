use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

#[derive(Default, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct State {
    #[serde(skip)]
    pub personal: bool,
    pub revision: u64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub version: Option<u64>,
    #[serde(default)]
    pub scope: Scope,
    #[serde(default)]
    pub catalog: BTreeMap<String, Vec<BTreeMap<String, String>>>,
    #[serde(default)]
    pub planning: BTreeMap<String, Vec<BTreeMap<String, String>>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub planning_baseline: Option<serde_json::Value>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub planning_history: Vec<serde_json::Value>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub environment_checks: Vec<serde_json::Value>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub readiness_history: Vec<serde_json::Value>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub readiness_override: Option<serde_json::Value>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub test_runs: Vec<super::test_runs::TestRun>,
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub http_requests: BTreeMap<usize, serde_json::Value>,
    #[serde(default, skip_serializing_if = "super::closure::ClosureState::is_empty")]
    pub closure: super::closure::ClosureState,
    #[serde(default, skip_serializing_if = "super::assurance::AssuranceState::is_empty")]
    pub assurance: super::assurance::AssuranceState,
    pub plan: String,
    pub build: String,
    pub quality: BTreeMap<String, String>,
    #[serde(default)]
    pub last_requirement_id: usize,
    pub requirements: Vec<Requirement>,
    pub cases: Vec<Case>,
    pub attempts: Vec<Attempt>,
    pub defects: Vec<Defect>,
    pub waivers: Vec<Waiver>,
    pub approved: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub approved_at: Option<String>,
    pub ready: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub invalidated: Option<String>,
    pub signoff: String,
}

#[derive(Default, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct Requirement {
    pub id: usize,
    #[serde(flatten)]
    pub details: Details,
    #[serde(default)]
    pub archived: bool,
    pub created_at: Option<String>,
    pub updated_at: Option<String>,
    #[serde(default)]
    pub history: Vec<Revision>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub comments: Vec<RequirementComment>,
}

#[derive(Deserialize, Serialize)]
pub(super) struct RequirementComment {
    pub actor: String,
    pub at: String,
    pub text: String,
}

#[derive(Deserialize, Serialize)]
pub(super) struct Revision {
    pub version: usize,
    pub actor: String,
    pub at: String,
    pub changes: BTreeMap<String, String>,
}

#[derive(Default, Deserialize, Serialize)]
#[serde(default)]
pub(super) struct Details {
    pub title: String,
    pub description: String,
    pub module: String,
    pub category: String,
    pub feature: String,
    #[serde(rename = "sourceType")]
    pub source_type: String,
    pub tags: Vec<String>,
    pub dependencies: Vec<usize>,
    pub source: String,
    pub assignee: String,
    pub kind: RequirementKind,
    pub priority: Priority,
    pub status: RequirementStatus,
    pub attachments: Vec<String>,
    pub acceptance: String,
    pub criteria: Vec<Criterion>,
    pub risk: String,
    pub risks: Vec<RequirementRisk>,
    pub testability: Testability,
    pub questions: String,
    pub clarifications: Vec<Clarification>,
}

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct Clarification {
    #[serde(flatten)]
    pub content: ClarificationContent,
    pub created_at: String,
    pub updated_at: String,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub replies: Vec<ClarificationReply>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub criterion_id: Option<u64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub resolved_at: Option<String>,
}

#[derive(Clone, Deserialize, Serialize)]
pub(super) struct ClarificationReply {
    pub text: String,
    pub at: String,
    pub actor: String,
}

#[derive(Deserialize, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub(super) struct ClarificationContent {
    pub id: u64,
    pub question: String,
    pub context: String,
    pub answer: String,
    pub reference: String,
    pub status: ClarificationStatus,
    pub blocking: bool,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub assignee: String,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub due_date: String,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub requirement_ids: Vec<usize>,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub decided_by: String,
}

#[derive(Deserialize, Serialize, PartialEq)]
pub(super) enum ClarificationStatus {
    Open,
    Answered,
    Resolved,
}

#[derive(Default, Deserialize, Serialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub(super) struct Testability {
    pub checks: BTreeMap<String, String>,
    pub notes: String,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub owner: String,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub due_date: String,
}

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct RequirementRisk {
    pub id: u64,
    pub title: String,
    pub description: String,
    pub category: RiskCategory,
    pub likelihood: u8,
    pub impact: u8,
    pub mitigation: String,
    pub status: RiskStatus,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub acceptance: Option<RiskAcceptance>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub score_history: Vec<RiskScore>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub defect_id: Option<usize>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub residual_likelihood: Option<u8>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub residual_impact: Option<u8>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub case_ids: Vec<usize>,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub owner: String,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub due_date: String,
}

#[derive(Deserialize, Serialize)]
pub(super) enum RiskCategory {
    Functional,
    Security,
    Performance,
    Data,
    Integration,
    Usability,
    Other,
}

#[derive(Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct RiskAcceptance {
    pub by: String,
    pub at: String,
    pub reason: String,
    pub until: String,
    #[serde(default)]
    pub revision: u64,
    #[serde(default)]
    pub evidence: String,
    #[serde(default)]
    pub personal: bool,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub approvals: Vec<RiskApproval>,
}

#[derive(Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct RiskApproval {
    pub actor: String,
    pub role: String,
    pub at: String,
    pub revision: u64,
    pub evidence: String,
    pub note: String,
}

#[derive(Clone, Deserialize, Serialize)]
pub(super) struct RiskScore {
    pub revision: u64,
    pub build: String,
    pub at: String,
    pub score: u8,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub residual: Option<u8>,
}

#[derive(PartialEq, Deserialize, Serialize)]
pub(super) enum RiskStatus {
    Open,
    Mitigating,
    Mitigated,
    #[serde(rename = "Pending approval")]
    PendingApproval,
    Accepted,
    Closed,
}

#[derive(Deserialize, Serialize)]
pub(super) struct Criterion {
    pub id: u64,
    pub format: CriterionFormat,
    pub text: String,
    pub given: String,
    pub when: String,
    pub then: String,
    #[serde(default, rename = "caseIds", skip_serializing_if = "Vec::is_empty")]
    pub case_ids: Vec<usize>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub examples: Vec<Vec<String>>,
}

#[derive(PartialEq, Deserialize, Serialize)]
pub(super) enum CriterionFormat {
    Text,
    Gherkin,
}

#[derive(Default, Deserialize, Serialize)]
pub(super) enum RequirementKind {
    #[default]
    Functional,
    #[serde(rename = "Non-Functional")]
    NonFunctional,
    #[serde(rename = "Business Rule")]
    BusinessRule,
    Constraint,
    Interface,
}
#[derive(Default, Deserialize, Serialize)]
pub(super) enum Priority {
    Low,
    #[default]
    Medium,
    High,
    Critical,
}
#[derive(Default, Deserialize, Serialize)]
pub(super) enum RequirementStatus {
    #[default]
    Draft,
    #[serde(rename = "In Review")]
    InReview,
    Approved,
    Rejected,
    Deferred,
}

#[derive(Deserialize, Serialize)]
pub(super) struct Case {
    #[serde(
        default,
        rename = "needsRetest",
        skip_serializing_if = "std::ops::Not::not"
    )]
    pub needs_retest: bool,
    pub id: usize,
    pub req: usize,
    pub title: String,
    pub expected: String,
    pub key: String,
    pub gate: Gate,
    #[serde(flatten)]
    pub details: CaseDetails,
}

#[derive(Clone, Default, Deserialize, Serialize, PartialEq)]
#[serde(default, rename_all = "camelCase")]
pub(super) struct CaseDetails {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub test_type: Option<TestType>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub review: Option<CaseReview>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub version: Option<u32>,
    #[serde(skip_serializing_if = "String::is_empty")]
    pub steps: String,
    #[serde(skip_serializing_if = "String::is_empty")]
    pub preconditions: String,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub step_expected: Vec<String>,
    #[serde(skip_serializing_if = "String::is_empty")]
    pub owner: String,
    #[serde(skip_serializing_if = "String::is_empty")]
    pub priority: String,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub tags: Vec<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub estimate_minutes: Option<f64>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub dataset_ids: Vec<String>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub shared_step_ids: Vec<String>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub history: Vec<CaseRevision>,
}

#[derive(Clone, PartialEq, Deserialize, Serialize)]
pub(super) struct CaseRevision {
    pub version: u32,
    pub at: String,
    pub summary: String,
    pub snapshot: serde_json::Value,
}

#[derive(Clone, Copy, PartialEq, Deserialize, Serialize)]
#[serde(rename_all = "lowercase")]
pub(super) enum TestType { Functional, Performance }

#[derive(Clone, Copy, PartialEq, Deserialize, Serialize)]
pub(super) enum CaseReview {
    Draft,
    #[serde(rename = "In review")]
    InReview,
    Ready,
}

#[derive(Clone, Copy, PartialEq, Deserialize, Serialize)]
#[serde(rename_all = "lowercase")]
pub(super) enum Gate {
    Mandatory,
    Optional,
    Latency,
}

#[derive(Clone, Copy, PartialEq, Deserialize, Serialize)]
#[serde(rename_all = "lowercase")]
pub(super) enum Status {
    Pass,
    Fail,
    Blocked,
    Skipped,
    Unknown,
}

#[derive(Clone, Copy, PartialEq, Deserialize, Serialize)]
#[serde(rename_all = "lowercase")]
pub(super) enum Source {
    Http,
    Manual,
    Pw,
    Junit,
    Csv,
    Jtl,
    Cypress,
    Selenium,
    Newman,
    K6,
    Lighthouse,
    Axe,
    Zap,
}

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct Attempt {
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub build: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub case_version: Option<u32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub dataset_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub duration_ms: Option<u64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub environment: Option<serde_json::Value>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub device_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub run_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub import_receipt: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub report_job: Option<i64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub outcome_reason: Option<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub steps: Vec<super::test_runs::StepResult>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub corrections: Vec<serde_json::Value>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub attachments: Vec<String>,
    pub id: usize,
    pub case: usize,
    pub at: String,
    pub source: Source,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub category: Option<String>,
    pub status: Status,
    pub evidence: String,
    pub samples: Vec<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub k6: Option<super::K6Summary>,
    pub retry_of: Option<usize>,
}

#[derive(Deserialize, Serialize)]
pub(super) struct Defect {
    #[serde(flatten)]
    pub detail: super::test_runs::DefectDetail,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub reproduction: Option<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub attachments: Vec<String>,
    #[serde(rename = "createdAt", skip_serializing_if = "Option::is_none")]
    pub created_at: Option<String>,
    pub id: usize,
    pub case: usize,
    pub attempt: usize,
    pub title: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub severity: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub owner: Option<String>,
    #[serde(rename = "assigneeId", default, skip_serializing_if = "Option::is_none")]
    pub assignee_id: Option<String>,
    pub status: DefectStatus,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub revision: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub retest: Option<usize>,
}

#[derive(PartialEq, Deserialize, Serialize)]
#[serde(rename_all = "kebab-case")]
pub(super) enum DefectStatus {
    Open,
    Triaged,
    Fixing,
    ReadyForRetest,
    Closed,
    Reopened,
}

#[derive(Deserialize, Serialize)]
pub(super) struct Waiver {
    pub case: usize,
    pub attempt: usize,
    pub expires: String,
    pub reason: String,
    pub at: String,
}

#[derive(Default, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct Scope {
    pub objectives: String,
    pub included: String,
    pub excluded: String,
    pub assumptions: String,
    pub requirements: Vec<usize>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub exclusions: Vec<ScopeExclusion>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub objective_measures: Vec<ScopeObjective>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub assumption_reviews: Vec<ScopeAssumption>,
}

#[derive(Clone, Deserialize, Serialize)]
pub(super) struct ScopeExclusion {
    pub item: String,
    pub reason: String,
}

#[derive(Clone, PartialEq, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct ScopeObjective {
    pub objective: String,
    pub measure: String,
    pub exit_criterion: String,
}

#[derive(Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct ScopeAssumption {
    pub assumption: String,
    pub status: AssumptionStatus,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub evidence: String,
}

#[derive(Clone, Deserialize, Serialize)]
pub(super) enum AssumptionStatus {
    Unchecked,
    Verified,
    Invalidated,
}
