use super::{field, model::*, now, Result, V};
use chrono::{DateTime, Utc};
use serde::Deserialize;

#[derive(Debug, serde::Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct K6Summary {
    pub requests: u64,
    pub p95_ms: f64,
    pub failure_rate: f64,
    pub thresholds_passed: bool,
}

#[derive(Debug)]
pub struct ImportedAttempt {
    pub key: String,
    pub status: String,
    pub evidence: String,
    pub samples: Vec<u64>,
    pub k6: Option<K6Summary>,
}

impl State {
    pub fn require_ready(&self) -> Result<()> {
        if (!self.personal && !self.approved) || !self.ready {
            return Err("Complete readiness first".into());
        }
        Ok(())
    }

    fn latest(&self, case: usize) -> Option<&Attempt> {
        self.attempts.iter().rev().find(|a| a.case == case)
    }

    pub fn record(
        &mut self,
        case: usize,
        status: Status,
        source: Source,
        category: Option<String>,
        evidence: String,
        measurements: (Vec<u64>, Option<K6Summary>),
    ) -> Result<()> {
        let target = self
            .cases
            .iter()
            .find(|c| c.id == case)
            .ok_or("Unknown case")?;
        let id = self.attempts.len() + 1;
        let attempt = Attempt {
            attachments: vec![],
            id,
            case,
            status,
            source,
            category,
            evidence,
            samples: measurements.0,
            k6: measurements.1,
            at: now(),
            retry_of: self.latest(case).map(|a| a.id),
        };
        attempt.validate(target.gate)?;
        for defect in self
            .defects
            .iter_mut()
            .filter(|d| d.case == case && d.status == DefectStatus::ReadyForRetest)
        {
            defect.status = if status == Status::Pass {
                DefectStatus::Closed
            } else {
                DefectStatus::Reopened
            };
            defect.retest = Some(id);
        }
        self.attempts.push(attempt);
        Ok(())
    }

    pub fn import(&mut self, format: &str, items: Vec<ImportedAttempt>) -> Result<()> {
        self.require_ready()?;
        let source = match format {
            "pw" => Source::Pw,
            "junit" => Source::Junit,
            "csv" => Source::Csv,
            "jtl" => Source::Jtl,
            "cypress" => Source::Cypress,
            "selenium" => Source::Selenium,
            "newman" => Source::Newman,
            "k6" => Source::K6,
            "lighthouse" => Source::Lighthouse,
            "axe" => Source::Axe,
            "zap" => Source::Zap,
            _ => return Err("Unsupported adapter".into()),
        };
        if items.is_empty() {
            return Err("Empty report".into());
        }
        for item in items {
            let case = self
                .cases
                .iter()
                .find(|c| c.key == item.key)
                .ok_or_else(|| {
                    format!(
                        "Unmapped case key: {}",
                        item.key.chars().take(180).collect::<String>()
                    )
                })?;
            let status = Status::deserialize(V::String(item.status))
                .map_err(|_| "Invalid imported status")?;
            self.record(
                case.id,
                status,
                source,
                None,
                item.evidence,
                (item.samples, item.k6),
            )?;
        }
        Ok(())
    }

    pub fn open_defect(&mut self, data: &V) -> Result<()> {
        let attempt = self
            .attempts
            .iter()
            .find(|a| data["attempt"] == a.id)
            .ok_or("Unknown attempt")?;
        if attempt.status != Status::Fail
            || self.latest(attempt.case).map(|a| a.id) != Some(attempt.id)
        {
            return Err("Select the latest failed attempt".into());
        }
        let severity = match data.get("severity") {
            Some(value) => Some(
                value
                    .as_str()
                    .filter(|s| matches!(*s, "Critical" | "High" | "Medium" | "Low"))
                    .ok_or("Invalid severity")?
                    .into(),
            ),
            None => None,
        };
        let owner = data
            .get("owner")
            .map(|_| field(data, "owner").map(str::to_owned))
            .transpose()?;
        self.defects.push(Defect {
            attachments: data
                .get("attachments")
                .map(super::requirements::attachments)
                .transpose()?
                .unwrap_or_default(),
            reproduction: data
                .get("reproduction")
                .map(|_| field(data, "reproduction").map(str::to_owned))
                .transpose()?,
            created_at: Some(now()),
            severity,
            owner,
            id: self.defects.len() + 1,
            case: attempt.case,
            attempt: attempt.id,
            title: field(data, "title")?.into(),
            status: DefectStatus::Open,
            revision: None,
            retest: None,
        });
        Ok(())
    }

    pub fn transition(&mut self, data: &V) -> Result<()> {
        use DefectStatus::*;
        let defect = self
            .defects
            .iter_mut()
            .find(|d| data["id"] == d.id)
            .ok_or("Unknown defect")?;
        defect.status = match defect.status {
            Open | Reopened => Triaged,
            Triaged => Fixing,
            Fixing => ReadyForRetest,
            ReadyForRetest | Closed => return Err("Retest required".into()),
        };
        Ok(())
    }

    pub fn waive(&mut self, data: &V) -> Result<()> {
        let case = self
            .cases
            .iter()
            .find(|c| data["case"] == c.id)
            .ok_or("Unknown case")?;
        let attempt = self
            .latest(case.id)
            .filter(|a| {
                case.gate == Gate::Latency
                    && a.status == Status::Fail
                    && a.validate(case.gate).is_ok()
            })
            .ok_or("Only a failed latency gate can be waived")?;
        let expires =
            DateTime::parse_from_rfc3339(field(data, "expires")?).map_err(|_| "Invalid expiry")?;
        if expires <= Utc::now() {
            return Err("Waiver expired".into());
        }
        self.waivers.push(Waiver {
            case: case.id,
            attempt: attempt.id,
            expires: expires.to_rfc3339(),
            reason: field(data, "reason")?.into(),
            at: now(),
        });
        Ok(())
    }
}
