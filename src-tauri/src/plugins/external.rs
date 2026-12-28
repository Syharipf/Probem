//! Local summary imports. The only retained fields are aggregate measurements.
use super::{Item, INVALID, LIMIT};
use crate::domain::K6Summary;
use serde_json::Value;

const MAX_ROWS: usize = 20_000;
type Summary = Result<(&'static str, String), String>;

pub(super) fn parse(format: &str, raw: &str) -> Result<Vec<Item>, String> {
    if raw.len() > 4 * 1024 * 1024 {
        return Err(LIMIT.into());
    }
    let doc: Value = serde_json::from_str(raw).map_err(|_| INVALID)?;
    let mut aggregate = None;
    let (status, evidence) = match format {
        "newman" => newman(&doc)?,
        "k6" => {
            let summary = k6(&doc)?;
            let K6Summary {
                requests,
                p95_ms,
                failure_rate,
                thresholds_passed,
            } = summary;
            let status = outcome(
                !thresholds_passed || failure_rate > 0.0 || p95_ms > 300.0,
                requests < 5,
            );
            aggregate = Some(summary);
            (status,format!("k6 · HTTP requests {requests} · Reported p95 {p95_ms} ms · Failure rate {failure_rate} · Checks and thresholds passed {thresholds_passed} · Aggregate only"))
        }
        "lighthouse" => lighthouse(&doc)?,
        "axe" => axe(&doc)?,
        "zap" => zap(&doc)?,
        _ => return Err(INVALID.into()),
    };
    Ok(vec![Item {
        key: format.into(),
        status: status.into(),
        evidence,
        samples: vec![],
        k6: aggregate,
        duration_ms: None,
    }])
}

fn rows(value: &Value) -> Result<&[Value], String> {
    let items = value.as_array().ok_or(INVALID)?;
    if items.len() > MAX_ROWS {
        return Err(LIMIT.into());
    }
    if !items.iter().all(Value::is_object) {
        return Err(INVALID.into());
    }
    Ok(items)
}
fn ratio(value: &Value) -> Result<f64, String> {
    value
        .as_f64()
        .filter(|x| (0.0..=1.0).contains(x))
        .ok_or_else(|| INVALID.into())
}
fn outcome(failed: bool, incomplete: bool) -> &'static str {
    if failed {
        "fail"
    } else if incomplete {
        "unknown"
    } else {
        "pass"
    }
}

fn newman(doc: &Value) -> Summary {
    let run = &doc["run"];
    let stats = &run["stats"];
    let totals = |name: &str| -> Result<(u64, u64, u64), String> {
        let v = &stats[name];
        let total = v["total"].as_u64().ok_or(INVALID)?;
        let failed = v["failed"].as_u64().ok_or(INVALID)?;
        let pending = v
            .get("pending")
            .map_or(Some(0), Value::as_u64)
            .ok_or(INVALID)?;
        if total > MAX_ROWS as u64 || failed > total || pending > total - failed {
            return Err(INVALID.into());
        }
        Ok((total, failed, pending))
    };
    let (requests, request_errors, skipped) = totals("requests")?;
    let (assertions, failed, pending) = totals("assertions")?;
    let failures = rows(&run["failures"])?.len();
    if requests == 0 || rows(&run["executions"])?.len() as u64 != requests {
        return Err(INVALID.into());
    }
    Ok((outcome(request_errors>0 || failures>0 || failed>0,assertions==0 || pending>0 || skipped>0),
       format!("Newman · Requests {requests} · Request errors {request_errors} · Assertions {assertions} · Failed {failed} · Pending {pending} · Run failures {failures}")))
}

fn k6(doc: &Value) -> Result<K6Summary, String> {
    let metrics = doc["metrics"].as_object().ok_or(INVALID)?;
    let metric = |key: &str| -> Result<&Value, String> {
        let entry = metrics.get(key).ok_or(INVALID)?;
        Ok(entry.get("values").unwrap_or(entry))
    };
    let count = metric("http_reqs")?["count"]
        .as_u64()
        .filter(|n| *n > 0)
        .ok_or(INVALID)?;
    let latency = metric("http_req_duration")?["p(95)"]
        .as_f64()
        .filter(|v| *v >= 0.0)
        .ok_or(INVALID)?;
    let errors = metric("http_req_failed")?;
    let rate = ratio(errors.get("rate").unwrap_or(&errors["value"]))?;
    if errors.get("passes").is_some() || errors.get("fails").is_some() {
        // For k6 Rate, "passes" counts true values, here HTTP failures.
        let failures = errors["passes"].as_u64().ok_or(INVALID)?;
        let successes = errors["fails"].as_u64().ok_or(INVALID)?;
        if failures.checked_add(successes) != Some(count) || ((failures == 0) != (rate == 0.0)) {
            return Err(INVALID.into());
        }
    }
    let mut failed = false;
    if metrics.contains_key("checks") {
        let checks = metric("checks")?;
        failed |= ratio(checks.get("rate").unwrap_or(&checks["value"]))? < 1.0;
    }
    for entry in metrics.values() {
        if !entry.is_object() {
            return Err(INVALID.into());
        }
        if let Some(thresholds) = entry.get("thresholds") {
            for limit in thresholds.as_object().ok_or(INVALID)?.values() {
                // Legacy summary flags indicate failure. Modern thresholds carry an explicit ok field.
                failed |= if let Some(flag) = limit.as_bool() {
                    flag
                } else {
                    !limit["ok"].as_bool().ok_or(INVALID)?
                };
            }
        }
    }
    Ok(K6Summary {
        requests: count,
        p95_ms: latency,
        failure_rate: rate,
        thresholds_passed: !failed,
    })
}

fn lighthouse(doc: &Value) -> Summary {
    if !doc["runtimeError"].is_null() || !doc["lighthouseVersion"].is_string() {
        return Err(INVALID.into());
    }
    let category = &doc["categories"]["accessibility"];
    let score = ratio(&category["score"])?;
    let audits = rows(&category["auditRefs"])?;
    if audits.is_empty() {
        return Err(INVALID.into());
    }
    let mut failed = score < 1.0;
    let mut incomplete = false;
    let mut measured = 0;
    for item in audits {
        let id = item["id"].as_str().ok_or(INVALID)?;
        let audit = &doc["audits"][id];
        match audit["scoreDisplayMode"].as_str().ok_or(INVALID)? {
            "manual" | "notApplicable" | "informative" => (),
            "error" => incomplete = true,
            "binary" | "numeric" | "metricSavings" => {
                measured += 1;
                failed |= ratio(&audit["score"])? < 1.0
            }
            _ => return Err(INVALID.into()),
        }
    }
    Ok((outcome(failed,incomplete || measured==0),format!("Lighthouse · Automated accessibility score {score} · Scored audits {measured} · Manual review separate")))
}

fn axe(doc: &Value) -> Summary {
    let count = |name: &str| -> Result<usize, String> {
        let results = rows(&doc[name])?;
        if results
            .iter()
            .any(|row| row["id"].as_str().is_none_or(str::is_empty) || !row["nodes"].is_array())
        {
            return Err(INVALID.into());
        }
        Ok(results.len())
    };
    let passed = count("passes")?;
    let violations = count("violations")?;
    let incomplete = count("incomplete")?;
    Ok((
        outcome(violations > 0, incomplete > 0 || passed == 0),
        format!(
            "axe-core · Rules passed {passed} · Violations {violations} · Incomplete {incomplete}"
        ),
    ))
}

fn zap(doc: &Value) -> Summary {
    let sites = rows(&doc["site"])?;
    if sites.is_empty() {
        return Err(INVALID.into());
    }
    let mut counts = [0usize; 4];
    let mut total = 0;
    for site in sites {
        for alert in rows(&site["alerts"])? {
            total += 1;
            if total > MAX_ROWS {
                return Err(LIMIT.into());
            }
            let risk = &alert["riskcode"];
            let level = risk
                .as_u64()
                .or_else(|| risk.as_str()?.parse().ok())
                .filter(|v| *v <= 3)
                .ok_or(INVALID)?;
            counts[level as usize] += 1;
        }
    }
    let [info, low, medium, high] = counts;
    Ok((outcome(low+medium+high>0,false),format!("ZAP · Sites {} · Alerts by risk · Informational {info} · Low {low} · Medium {medium} · High {high}",sites.len())))
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn imported(format: &str, value: Value) -> Item {
        let mut items = parse(format, &value.to_string()).unwrap();
        assert_eq!(items.len(), 1);
        let item = items.remove(0);
        assert_eq!(item.key, format);
        assert!(!item.evidence.contains("secret"));
        assert!(item.samples.is_empty());
        assert_eq!(item.k6.is_some(), format == "k6");
        item
    }

    #[test]
    fn newman_counts_and_errors() {
        let mut report = json!({"run":{"stats":{"requests":{"total":1,"failed":0},"assertions":{"total":1,"failed":0}},"failures":[],"executions":[{"response":"secret"}]}});
        assert_eq!(imported("newman", report.clone()).status, "pass");
        report["run"]["stats"]["assertions"]["total"] = json!(0);
        assert_eq!(imported("newman", report.clone()).status, "unknown");
        report["run"]["failures"] = json!([{"error":"secret"}]);
        assert_eq!(imported("newman", report).status, "fail");
    }

    #[test]
    fn performance_summary_preserves_reported_metrics_without_sample_invention() {
        let mut report = json!({"metrics":{"http_reqs":{"count":5},"http_req_duration":{"p(95)":300},"http_req_failed":{"value":0},"checks":{"value":1}}});
        let item = imported("k6", report.clone());
        assert_eq!(item.status, "pass");
        let summary = item.k6.unwrap();
        assert_eq!(summary.requests, 5);
        assert_eq!(summary.p95_ms, 300.0);
        report["metrics"]["http_reqs"]["count"] = json!(4);
        assert_eq!(imported("k6", report.clone()).status, "unknown");
        report["metrics"]["checks"]["value"] = json!(0.9);
        assert!(!imported("k6", report.clone()).k6.unwrap().thresholds_passed);
        report["metrics"]["checks"]["value"] = json!(1);
        report["metrics"]["http_req_duration"] = json!({"values":{"p(95)":300.0001}});
        assert_eq!(imported("k6", report.clone()).status, "fail");
        report["metrics"]["http_req_duration"] =
            json!({"values":{"p(95)":200},"thresholds":{"secret":{"ok":false}}});
        assert_eq!(imported("k6", report.clone()).status, "fail");
        report["metrics"]["http_req_failed"] = json!({"value":0,"passes":1,"fails":3});
        assert!(parse("k6", &report.to_string()).is_err());
        report["metrics"]["http_req_failed"] = json!({"value":-1});
        assert!(parse("k6", &report.to_string()).is_err());
    }

    #[test]
    fn accessibility_results_are_conservative() {
        let mut doc = json!({"lighthouseVersion":"13","categories":{"accessibility":{"score":1,"auditRefs":[{"id":"secret"}]}},"audits":{"secret":{"scoreDisplayMode":"binary","score":1}}});
        assert_eq!(imported("lighthouse", doc.clone()).status, "pass");
        doc["audits"]["secret"]["score"] = json!(0);
        assert_eq!(imported("lighthouse", doc).status, "fail");
        let mut axe =
            json!({"violations":[],"passes":[{"id":"secret","nodes":[{}]}],"incomplete":[]});
        assert_eq!(imported("axe", axe.clone()).status, "pass");
        axe["incomplete"] = axe["passes"].clone();
        assert_eq!(imported("axe", axe.clone()).status, "unknown");
        axe["violations"] = axe["passes"].clone();
        assert_eq!(imported("axe", axe).status, "fail");
    }

    #[test]
    fn offline_report_counts_only() {
        let doc = json!({"site":[{"alerts":[{"riskcode":"3","name":"secret"}]}]});
        assert_eq!(imported("zap", doc).status, "fail");
        assert!(parse("zap", r#"{"site":[{"alerts":[{"riskcode":"bad"}]}]}"#).is_err());
    }
    #[test]
    fn missing_and_oversized_reports_are_rejected() {
        for key in ["newman", "k6", "axe", "lighthouse", "zap"] {
            for raw in ["{}", "[]", "{"] {
                assert!(parse(key, raw).is_err())
            }
        }
        assert!(parse("newman", &" ".repeat(4 * 1024 * 1024 + 1)).is_err());
    }
}
