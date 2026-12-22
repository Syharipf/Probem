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
    pub plan: String,
    pub build: String,
    pub quality: BTreeMap<String, String>,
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
}

#[derive(Deserialize, Serialize, PartialEq)]
pub(super) struct ClarificationContent {
    pub id: u64,
    pub question: String,
    pub context: String,
    pub answer: String,
    pub reference: String,
    pub status: ClarificationStatus,
    pub blocking: bool,
}

#[derive(Deserialize, Serialize, PartialEq)]
pub(super) enum ClarificationStatus {
    Open,
    Answered,
    Resolved,
}

#[derive(Default, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub(super) struct Testability {
    pub checks: BTreeMap<String, String>,
    pub notes: String,
}

#[derive(Deserialize, Serialize)]
pub(super) struct RequirementRisk {
    pub id: u64,
    pub title: String,
    pub description: String,
    pub category: RiskCategory,
    pub likelihood: u8,
    pub impact: u8,
    pub mitigation: String,
    pub status: RiskStatus,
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

#[derive(Deserialize, Serialize)]
pub(super) enum RiskStatus {
    Open,
    Mitigating,
    Mitigated,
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
}

#[derive(Deserialize, Serialize)]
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
    pub id: usize,
    pub req: usize,
    pub title: String,
    pub expected: String,
    pub key: String,
    pub gate: Gate,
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
pub(super) struct Scope {
    pub objectives: String,
    pub included: String,
    pub excluded: String,
    pub assumptions: String,
    pub requirements: Vec<usize>,
}
