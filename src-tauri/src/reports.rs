use serde_json::Value;
use std::collections::BTreeMap;
use std::fmt::Write;

fn escape(s: &str) -> String {
    s.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
}

fn field(v: &Value) -> String {
    match v {
        Value::String(s) => s.clone(),
        Value::Null => "—".into(),
        _ => v.to_string(),
    }
}

fn table(
    html: &mut String,
    title: &str,
    headers: &[&str],
    rows: impl IntoIterator<Item = Vec<String>>,
) {
    write!(html, "<table><caption>{title}</caption><thead><tr>").unwrap();
    for h in headers {
        write!(html, "<th scope=col>{h}</th>").unwrap();
    }
    html.push_str("</tr></thead><tbody>");
    let mut empty = true;
    for row in rows {
        empty = false;
        html.push_str("<tr>");
        for cell in row {
            write!(html, "<td>{}</td>", escape(&cell)).unwrap();
        }
        html.push_str("</tr>");
    }
    if empty {
        write!(
            html,
            "<tr><td colspan={}>No records</td></tr>",
            headers.len()
        )
        .unwrap();
    }
    html.push_str("</tbody></table>");
}

fn bar(html: &mut String, label: &str, n: u64, d: u64) {
    let rate = if d == 0 {
        "N/A".into()
    } else {
        format!("{:.1}%", 100. * n as f64 / d as f64)
    };
    write!(
        html,
        "<div>{} · {n}/{d} · {rate} <progress aria-hidden=true max={} value={n}></progress></div>",
        escape(label),
        d.max(1)
    )
    .unwrap();
}

fn latency(a: &Value) -> String {
    let Some(samples) = a["samples"].as_array() else {
        return "—".into();
    };
    let mut durations: Vec<_> = samples.iter().filter_map(Value::as_u64).collect();
    let n = durations.len();
    if samples.is_empty() {
        return "—".into();
    }
    if n < 5 || n != samples.len() || a["evidence"].as_str().unwrap_or("").is_empty() {
        return format!("Unknown · {n} valid");
    }
    let rank = (n * 95).div_ceil(100);
    let (_, p95, _) = durations.select_nth_unstable(rank - 1);
    format!("{p95} ms · n={n}")
}

pub fn render(snapshot: &Value, kind: &str) -> Result<String, String> {
    let title = match kind {
        "plan" => "Test plan",
        "rtm" => "Requirements traceability",
        "cases" => "Case catalog",
        "runs" => "Run log",
        "defects" => "Defect register",
        "closure" => "Release closure",
        _ => return Err("Unknown document type".into()),
    };
    let s = &snapshot["state"];
    let items = |key: &str| s[key].as_array().ok_or_else(|| format!("Missing {key}"));
    let (reqs, cases, attempts, defects) = (
        items("requirements")?,
        items("cases")?,
        items("attempts")?,
        items("defects")?,
    );
    let private = snapshot["redacted"] == true;
    let note = |v: &Value| {
        if private {
            "[redacted]".into()
        } else {
            field(v)
        }
    };
    let mut html = format!(
        r#"<!doctype html><html lang=en><meta charset=utf-8>
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<meta name=viewport content="width=device-width,initial-scale=1"><title>Probem · {title}</title>
<style>body{{color:#18263d;font:15px/1.5 system-ui;max-width:75rem;margin:3% auto;padding:1rem;overflow-wrap:anywhere}}header,th{{background:#edf2fa}}header,td,th{{padding:.75rem}}table{{width:100%;border-collapse:collapse;table-layout:fixed}}td{{border-bottom:1px solid #d5e0f1;vertical-align:top;white-space:pre-wrap}}caption,h2{{font-size:1.2rem;font-weight:bold;margin:2rem 0 .4rem}}th,caption{{text-align:left}}progress{{width:40%;float:right;accent-color:#254cda}}tr{{break-inside:avoid}}@media print{{body{{font-size:10pt}}}}</style>
<header>Probem · {} · HTML v1<h1>{title}</h1>Project {} · Snapshot {} · {} UTC<br>Build {} · Revision {}<br>Digest {}</header>"#,
        if private { "Redacted" } else { "Internal" },
        escape(&field(&snapshot["project"])),
        escape(&field(&snapshot["id"])),
        escape(&field(&snapshot["at"])),
        escape(&note(&s["build"])),
        escape(&field(&s["revision"])),
        escape(&field(&snapshot["digest"]))
    );
    let mut history: BTreeMap<u64, Vec<&Value>> = BTreeMap::new();
    let mut issues: BTreeMap<u64, Vec<String>> = BTreeMap::new();
    for a in attempts {
        history
            .entry(a["case"].as_u64().ok_or("Invalid attempt")?)
            .or_default()
            .push(a);
    }
    for d in defects {
        issues
            .entry(d["case"].as_u64().ok_or("Invalid defect")?)
            .or_default()
            .push(format!("D{} {}", d["id"], field(&d["status"])));
    }
    let runs = |c: &Value| {
        history
            .get(&c["id"].as_u64().unwrap_or_default())
            .map(Vec::as_slice)
            .unwrap_or_default()
    };
    let latest = |c: &Value| {
        if c["needsRetest"] == true {
            return &Value::Null;
        }
        runs(c)
            .iter()
            .rev()
            .find(|a| a["status"] != "running" && a["status"] != "queued")
            .copied()
            .unwrap_or(&Value::Null)
    };
    let status = |c: &Value| {
        if c["needsRetest"] == true {
            "Needs retest"
        } else {
            latest(c)["status"].as_str().unwrap_or("missing")
        }
    };
    let refs = |c: &Value| {
        issues
            .get(&c["id"].as_u64().unwrap_or_default())
            .map(|v| v.join(", "))
            .unwrap_or_default()
    };
    match kind {
        "plan" => {
            write!(
                html,
                "<h2>Scope, risks and strategy</h2><p style='white-space:pre-wrap'>{}</p>",
                escape(&note(&s["plan"]))
            )
            .unwrap();
            table(
                &mut html,
                "Quality review",
                &["Characteristic", "Disposition"],
                s["quality"]
                    .as_object()
                    .into_iter()
                    .flatten()
                    .map(|(k, v)| {
                        vec![
                            k.clone(),
                            if v == "" {
                                "Applicable".into()
                            } else {
                                format!("N/A · {}", note(v))
                            },
                        ]
                    }),
            );
            let scope = &s["scope"];
            if scope.is_object() {
                table(
                    &mut html,
                    "Scope & objectives",
                    &["Field", "Details"],
                    [
                        ("Objectives", "objectives"),
                        ("In scope", "included"),
                        ("Out of scope", "excluded"),
                        ("Assumptions", "assumptions"),
                    ]
                    .into_iter()
                    .map(|(label, key)| vec![label.into(), note(&scope[key])]),
                );
                table(
                    &mut html,
                    "Measurable objectives",
                    &["Objective", "Success measure", "Exit criterion"],
                    scope["objectiveMeasures"].as_array().into_iter().flatten().map(|row| {
                        let linked = s["planning"]["criteria"].as_array().into_iter().flatten()
                            .find(|entry| entry["phase"] == "Exit" && (entry["id"] == row["exitCriterion"] ||
                                row["exitCriterion"].as_str().and_then(|value| value.strip_prefix("title:")) == entry["title"].as_str()));
                        vec![note(&row["objective"]), note(&row["measure"]),
                            note(linked.map_or(&row["exitCriterion"], |entry| &entry["title"]))]
                    }),
                );
                table(
                    &mut html,
                    "Out-of-scope items",
                    &["Item", "Reason"],
                    scope["exclusions"].as_array().into_iter().flatten()
                        .map(|row| vec![note(&row["item"]), note(&row["reason"])]),
                );
                table(
                    &mut html,
                    "Assumption reviews",
                    &["Assumption", "Status", "Evidence"],
                    scope["assumptionReviews"].as_array().into_iter().flatten()
                        .map(|row| vec![note(&row["assumption"]), field(&row["status"]), note(&row["evidence"])]),
                );
            }
            let selected = scope["requirements"].as_array();
            table(
                &mut html,
                "Requirements",
                &["Requirement", "Title", "In scope"],
                reqs.iter().map(|r| {
                    let inclusion = if r["archived"] == true {
                        "Archived"
                    } else if let Some(ids) = selected {
                        if ids.contains(&r["id"]) {
                            "Yes"
                        } else {
                            "No"
                        }
                    } else {
                        "—"
                    };
                    vec![field(&r["id"]), note(&r["title"]), inclusion.into()]
                }),
            );
            for (key, label) in [
                ("resources", "Resources & estimation"),
                ("schedule", "Schedule & milestones"),
                ("deliverables", "Deliverables"),
                ("types", "Test types"),
                ("techniques", "Test techniques"),
                ("quality", "Quality targets"),
                ("mitigation", "Risk mitigation"),
                ("criteria", "Entry & exit criteria"),
            ] {
                let Some(rows) = s["planning"][key]
                    .as_array()
                    .filter(|rows| !rows.is_empty())
                else {
                    continue;
                };
                table(
                    &mut html,
                    label,
                    &["Item", "Details"],
                    rows.iter().map(|row| {
                        let details = row
                            .as_object()
                            .into_iter()
                            .flatten()
                            .filter(|(name, value)| {
                                !matches!(name.as_str(), "title" | "evidence") && *value != ""
                            })
                            .map(|(name, value)| format!("{name}: {}", note(value)))
                            .collect::<Vec<_>>()
                            .join("\n");
                        vec![note(&row["title"]), details]
                    }),
                );
            }
        }
        "rtm" => {
            table(
                &mut html,
                "Requirement analysis",
                &[
                    "Requirement",
                    "Acceptance criteria",
                    "Risk",
                    "Open questions",
                ],
                reqs.iter().map(|r| {
                    vec![
                        format!("R{} · {}", r["id"], note(&r["title"])),
                        note(&r["acceptance"]),
                        note(&r["risk"]),
                        note(&r["questions"]),
                    ]
                }),
            );
            let mut mapped: BTreeMap<u64, Vec<&Value>> = BTreeMap::new();
            for c in cases {
                mapped
                    .entry(c["req"].as_u64().ok_or("Invalid mapping")?)
                    .or_default()
                    .push(c);
            }
            let mut rows = vec![];
            for r in reqs {
                let id = r["id"].as_u64().ok_or("Invalid requirement")?;
                let name = format!("R{id} · {}", note(&r["title"]));
                if let Some(slots) = mapped.get(&id) {
                    for c in slots {
                        rows.push(vec![
                            name.clone(),
                            format!("C{} · {}", c["id"], note(&c["title"])),
                            runs(c)
                                .iter()
                                .map(|a| format!("A{} {}", a["id"], field(&a["status"])))
                                .collect::<Vec<_>>()
                                .join(", "),
                            status(c).into(),
                            refs(c),
                        ]);
                    }
                } else {
                    rows.push(vec![
                        name,
                        "Unmapped".into(),
                        "—".into(),
                        "—".into(),
                        "—".into(),
                    ]);
                }
            }
            table(
                &mut html,
                "Baseline links",
                &[
                    "Requirement",
                    "Case / slot",
                    "Attempts",
                    "Latest",
                    "Defects",
                ],
                rows,
            );
        }
        "cases" => table(
            &mut html,
            "Planned slots",
            &[
                "ID",
                "Requirement",
                "Case",
                "Expected outcome",
                "Mapping",
                "Gate",
            ],
            cases.iter().map(|c| {
                vec![
                    field(&c["id"]),
                    field(&c["req"]),
                    note(&c["title"]),
                    note(&c["expected"]),
                    note(&c["key"]),
                    field(&c["gate"]),
                ]
            }),
        ),
        "runs" => table(
            &mut html,
            "Attempt history",
            &[
                "Attempt",
                "Retry of",
                "Case",
                "Time (UTC)",
                "Source",
                "Status",
                "Evidence",
                "p95",
            ],
            attempts.iter().map(|a| {
                vec![
                    field(&a["id"]),
                    field(&a["retryOf"]),
                    field(&a["case"]),
                    field(&a["at"]),
                    note(a.get("category").unwrap_or(&a["source"])),
                    field(&a["status"]),
                    if a["evidence"].as_str().unwrap_or("").is_empty() {
                        "Missing".into()
                    } else {
                        format!("See A{}", a["id"])
                    },
                    latency(a),
                ]
            }),
        ),
        "defects" => table(
            &mut html,
            "Findings",
            &[
                "ID", "Case", "Attempt", "Title", "Severity", "Owner", "Status", "Retest",
            ],
            defects.iter().map(|d| {
                vec![
                    field(&d["id"]),
                    field(&d["case"]),
                    field(&d["attempt"]),
                    note(&d["title"]),
                    field(&d["severity"]),
                    note(&d["owner"]),
                    field(&d["status"]),
                    field(&d["retest"]),
                ]
            }),
        ),
        _ => {
            write!(
                html,
                "<h2>Decision · {}</h2><p>Sign-off · {}</p>",
                escape(&field(&s["decision"])),
                escape(&note(&s["signoff"]))
            )
            .unwrap();
            let metric = |k: &str| {
                s["metrics"][k]
                    .as_u64()
                    .ok_or_else(|| format!("Missing metric {k}"))
            };
            for (label, n, d) in [
                ("Design coverage", "mapped", "total"),
                ("Conclusive progress", "conclusive", "planned"),
                ("Pass rate", "passes", "conclusive"),
            ] {
                bar(&mut html, label, metric(n)?, metric(d)?);
            }
            write!(html,"<p>{} attempts · {} retries · {} repeated slots · {} defects</p><h2>Latest terminal results</h2>",attempts.len(),metric("retries")?,cases.iter().filter(|c|runs(c).len()>1).count(),defects.len()).unwrap();
            let mut counts = BTreeMap::new();
            for c in cases {
                *counts.entry(status(c)).or_insert(0) += 1;
            }
            for (label, count) in counts {
                bar(&mut html, label, count, cases.len() as u64);
            }
            html.push_str("<p>Missing means no terminal result. Only pass and fail count toward progress. Latency uses nearest rank with at least five samples per attempt and a 300 ms limit.</p>");
            table(
                &mut html,
                "Gate review",
                &["Case", "Gate", "Latest", "p95", "Defects"],
                cases.iter().map(|c| {
                    vec![
                        field(&c["id"]),
                        field(&c["gate"]),
                        status(c).into(),
                        latency(latest(c)),
                        refs(c),
                    ]
                }),
            );
            if !defects.is_empty() {
                html.push_str("<h2>Defect status</h2>");
                let mut counts = BTreeMap::new();
                for d in defects {
                    *counts.entry(field(&d["status"])).or_insert(0) += 1;
                }
                for (label, count) in counts {
                    bar(&mut html, &label, count, defects.len() as u64);
                }
            }
            table(
                &mut html,
                "Waivers",
                &["Case", "Attempt", "Expiry", "Reason"],
                items("waivers")?.iter().map(|w| {
                    vec![
                        field(&w["case"]),
                        field(&w["attempt"]),
                        field(&w["expires"]),
                        note(&w["reason"]),
                    ]
                }),
            );
        }
    }
    for (document, key, label) in [
        ("cases", "caseDetails", "Test procedures"),
        ("cases", "scenarios", "Scenarios"),
        ("cases", "suites", "Suites"),
        ("closure", "lessons", "Lessons learned"),
    ] {
        if document != kind {
            continue;
        }
        let Some(entries) = s["catalog"][key].as_array().filter(|rows| !rows.is_empty()) else {
            continue;
        };
        let columns = if key == "caseDetails" {
            ["Case", "Title", "Preconditions", "Steps"]
        } else if key == "lessons" {
            ["Owner", "Lesson", "Follow-up", "Notes"]
        } else {
            ["Owner", "Title", "Cases", "Notes"]
        };
        table(
            &mut html,
            label,
            &columns,
            entries.iter().map(|r| {
                vec![
                    if key == "caseDetails" {
                        field(&r["id"])
                    } else {
                        note(&r["owner"])
                    },
                    note(&r["title"]),
                    note(if matches!(key, "suites" | "scenarios") {
                        &r["cases"]
                    } else {
                        &r["value"]
                    }),
                    note(&r["notes"]),
                ]
            }),
        );
    }
    html.push_str("</html>");
    Ok(html)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    #[test]
    fn frozen_reports_escape_text_and_withhold_evidence() {
        let mut snapshot = json!({"id":1,"digest":"a1b2","project":"P1","at":"2026-12-21T00:00:00Z","state":{
            "planning":{"criteria":[{"title":"Check <build>","notes":"private goal","evidence":"DO_NOT_EXPORT"}]},
            "scope":{"requirements":[1],"objectives":"private objective"},
            "plan":"<script>alert(1)</script>","build":"private","revision":1,
            "requirements":[{"id":1,"title":"checkout","acceptance":"total < 10","risk":"rounding issue","questions":"Which currency?"},{"id":2,"title":"Uncovered"}],
            "cases":[{"id":3,"req":1,"gate":"latency"}],
            "attempts":[{"case":3,"id":4,"status":"fail","evidence":"DO_NOT_EXPORT","samples":[400,220,150,120,100]}],
            "defects":[{"case":3,"id":1,"attempt":4,"status":"open"}],
            "decision":"no-go","waivers":[],
            "metrics":{"mapped":1,"total":2,"conclusive":1,"passes":0,"planned":1,"retries":0}
        }});
        for kind in ["plan", "rtm", "cases", "runs", "defects", "closure"] {
            let page = render(&snapshot, kind).unwrap();
            assert!(
                page.contains("a1b2")
                    && !page.contains("DO_NOT_EXPORT")
                    && !page.contains("<script>")
            );
            assert_eq!(page, render(&snapshot, kind).unwrap());
        }
        assert!(render(&snapshot, "plan")
            .unwrap()
            .contains("&lt;script&gt;"));
        assert!(render(&snapshot, "rtm").unwrap().contains("D1 open"));
        assert!(render(&snapshot, "rtm").unwrap().contains("Unmapped"));
        let page = render(&snapshot, "closure").unwrap();
        assert!(page.contains("400 ms") && page.contains("50.0%") && page.contains("no-go"));
        let plan = render(&snapshot, "plan").unwrap();
        assert!(
            plan.contains("Check &lt;build&gt;")
                && plan.contains("private objective")
                && plan.contains("private goal")
        );
        let internal = render(&snapshot, "rtm").unwrap();
        snapshot["redacted"] = json!(true);
        let redacted = render(&snapshot, "rtm").unwrap();
        for detail in ["total &lt; 10", "rounding issue", "Which currency?"] {
            assert!(internal.contains(detail));
            assert!(!redacted.contains(detail));
        }
        let page = render(&snapshot, "plan").unwrap();
        assert!(!page.contains("alert") && !page.contains("private"));
        assert!(render(&snapshot, "invalid").is_err());
    }
    #[test]
    fn undefined_denominators_and_incomplete_samples() {
        let mut html = String::new();
        bar(&mut html, "Coverage", 0, 0);
        assert!(html.contains("N/A"));
        for samples in [json!([10, 20, 30, 40]), json!([1, 2, 3, null, 5, 6])] {
            assert!(latency(&json!({"evidence":"E","samples":samples})).contains("Unknown"));
        }
    }
}
