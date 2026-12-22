use super::{model::*, Result};
use chrono::{DateTime, Utc};
use serde::Serialize;
use std::collections::{HashMap, HashSet};

#[derive(Clone, Copy, PartialEq, Serialize)]
pub(super) enum Decision {
    Go,
    Conditional,
    #[serde(rename = "No-go")]
    NoGo,
}

#[derive(Default, Serialize)]
pub(super) struct Metrics {
    pub mapped: usize,
    pub total: usize,
    pub planned: usize,
    pub conclusive: usize,
    pub passes: usize,
    pub retries: usize,
}

impl Attempt {
    pub fn validate(&self, gate: Gate) -> Result<()> {
        let is_jmeter = matches!(self.source, Source::Csv | Source::Jtl);
        let has_samples = !self.samples.is_empty();
        let is_k6 = self.source == Source::K6;
        if (is_jmeter || is_k6) != (gate == Gate::Latency)
            || is_jmeter != has_samples
            || is_k6 != self.k6.is_some()
        {
            return Err(
                "Latency cases require JMeter samples or a k6 summary. Map other results to non-latency cases."
                    .into(),
            );
        }
        if self.evidence.trim().is_empty() || self.evidence.len() > 4096 {
            return Err("Missing or invalid evidence".into());
        }
        if let Some(summary) = &self.k6 {
            if summary.requests == 0
                || !summary.p95_ms.is_finite()
                || summary.p95_ms < 0.0
                || !(0.0..=1.0).contains(&summary.failure_rate)
            {
                return Err("Invalid k6 summary".into());
            }
            if self.status == Status::Pass
                && (summary.requests < 5
                    || summary.p95_ms > 300.0
                    || summary.failure_rate != 0.0
                    || !summary.thresholds_passed)
            {
                return Err("Insufficient k6 evidence to pass the latency gate.".into());
            }
        }
        if is_jmeter && self.status == Status::Pass {
            // A reporter may fail a fast cohort for other reasons, but cannot
            // override a failing or under-sampled nearest-rank latency gate.
            let n = self.samples.len();
            let rank = (n * 95).div_ceil(100);
            if n < 5 || self.samples.iter().filter(|&&ms| ms <= 300).count() < rank {
                return Err("Latency pass requires at least five samples and p95 ≤ 300 ms".into());
            }
        }
        Ok(())
    }
}

impl State {
    fn active_requirements(&self) -> impl Iterator<Item = &Requirement> {
        self.requirements.iter().filter(|r| !r.archived)
    }

    fn mapped_count(&self) -> usize {
        let mapped: HashSet<_> = self.cases.iter().map(|case| case.req).collect();
        self.active_requirements()
            .filter(|r| mapped.contains(&r.id))
            .count()
    }

    pub fn has_open_questions(&self) -> bool {
        self.active_requirements()
            .any(|r| !r.details.questions.trim().is_empty())
    }

    pub fn baseline_complete(&self) -> bool {
        !self.plan.trim().is_empty()
            && !self.build.trim().is_empty()
            && self.active_requirements().next().is_some()
            && !self.has_open_questions()
            && self.mapped_count() == self.active_requirements().count()
            && self.cases.iter().any(|c| c.gate == Gate::Mandatory)
    }

    pub fn release(&self, at: DateTime<Utc>) -> (Metrics, Decision) {
        let latest: HashMap<_, _> = self
            .attempts
            .iter()
            .map(|attempt| (attempt.case, attempt))
            .collect();
        let open: HashSet<_> = self
            .defects
            .iter()
            .filter(|d| d.status != DefectStatus::Closed)
            .map(|d| d.case)
            .collect();
        let waived: HashSet<_> = self
            .waivers
            .iter()
            .filter(|w| DateTime::parse_from_rfc3339(&w.expires).is_ok_and(|expires| expires > at))
            .map(|w| (w.case, w.attempt))
            .collect();
        let mut metrics = Metrics {
            mapped: self.mapped_count(),
            total: self.active_requirements().count(),
            planned: self.cases.len(),
            retries: self.attempts.len() - latest.len(),
            ..Metrics::default()
        };
        let mut decision = if self.approved && self.ready && self.baseline_complete() {
            Decision::Go
        } else {
            Decision::NoGo
        };
        for case in &self.cases {
            let attempt = latest.get(&case.id);
            let status = attempt
                .filter(|a| a.validate(case.gate).is_ok())
                .map(|a| a.status);
            metrics.passes += usize::from(status == Some(Status::Pass));
            metrics.conclusive += usize::from(matches!(status, Some(Status::Pass | Status::Fail)));
            if !open.contains(&case.id)
                && (case.gate == Gate::Optional || status == Some(Status::Pass))
            {
                continue;
            }
            let covered = case.gate == Gate::Latency
                && status == Some(Status::Fail)
                && attempt.is_some_and(|a| waived.contains(&(case.id, a.id)));
            if !covered {
                decision = Decision::NoGo
            } else if decision == Decision::Go {
                decision = Decision::Conditional
            }
        }
        (metrics, decision)
    }
}
