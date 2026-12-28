use super::closure::ClosureSettings;
use super::model::{RequirementRisk, RiskStatus};
use super::digest;
use chrono::{DateTime, NaiveDate, Utc};
use serde_json::json;
use std::collections::HashSet;

/// A risk with a severe impact always needs a distinct Product manager
/// endorsement, regardless of the configured policy.
pub(super) fn critical(risk: &RequirementRisk) -> bool {
    risk.impact * risk.likelihood >= 20 || risk.residual_impact.zip(risk.residual_likelihood).is_some_and(|(impact, likelihood)| impact * likelihood >= 20)
}

/// Binds a decision to the exact risk content. Any edit changes this value,
/// so an old acceptance can never silently cover new content.
pub(super) fn evidence(requirement: usize, risk: &RequirementRisk) -> String {
    digest(
        &json!([
            requirement,
            risk.id,
            risk.title,
            risk.description,
            risk.category,
            risk.likelihood,
            risk.impact,
            risk.mitigation,
            risk.residual_likelihood,
            risk.residual_impact,
            risk.case_ids,
            risk.owner,
            risk.due_date,
            risk.defect_id
        ])
        .to_string(),
    )
}

pub(super) fn fresh(
    requirement: usize,
    risk: &RequirementRisk,
    revision: u64,
    at: DateTime<Utc>,
) -> bool {
    matches!(risk.status, RiskStatus::Accepted | RiskStatus::PendingApproval)
        && risk.acceptance.as_ref().is_some_and(|acceptance| {
            acceptance.revision == revision
                && acceptance.evidence == evidence(requirement, risk)
                && NaiveDate::parse_from_str(&acceptance.until, "%Y-%m-%d")
                    .is_ok_and(|until| until >= at.date_naive())
        })
}

fn distinct_actors(risk: &RequirementRisk) -> usize {
    let Some(acceptance) = &risk.acceptance else {
        return 0;
    };
    let mut actors = HashSet::new();
    if !acceptance.by.trim().is_empty() {
        actors.insert(acceptance.by.trim().to_ascii_lowercase());
    }
    for approval in &acceptance.approvals {
        if approval.revision == acceptance.revision && approval.evidence == acceptance.evidence {
            actors.insert(approval.actor.trim().to_ascii_lowercase());
        }
    }
    actors.len()
}

/// Returns true only when the acceptance is current and all required
/// dual-control endorsements are present.
pub(super) fn complete(
    requirement: usize,
    risk: &RequirementRisk,
    revision: u64,
    settings: &ClosureSettings,
    at: DateTime<Utc>,
) -> bool {
    if !fresh(requirement, risk, revision, at) {
        return false;
    }
    let Some(acceptance) = &risk.acceptance else {
        return false;
    };
    let endorsements = acceptance.approvals.iter().filter(|approval| {
        approval.revision == acceptance.revision
            && approval.evidence == acceptance.evidence
            && !approval.actor.eq_ignore_ascii_case(&acceptance.by)
    });
    let endorsements: Vec<_> = endorsements.collect();
    if !acceptance.personal && critical(risk)
        && !endorsements
            .iter()
            .any(|approval| approval.role == "pm")
    {
        return false;
    }
    acceptance.personal || !settings.require_risk_signoff
        || (distinct_actors(risk) >= 2 && !endorsements.is_empty())
}
