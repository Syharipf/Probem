use super::*;

fn ready() -> V {
    let mut s = new_state();
    let mut plan = json!({"plan":"Example","build":"42","quality":{}});
    for name in QUALITY {
        plan["quality"][name] = json!("");
    }
    apply(&mut s, "plan", &plan).unwrap();
    apply(&mut s, "requirement", &json!({"title":"Checkout"})).unwrap();
    for gate in ["mandatory", "latency"] {
        apply(
            &mut s,
            "case",
            &json!({"key":gate,"title":gate,"req":1,"expected":"OK","gate":gate}),
        )
        .unwrap();
    }
    apply(&mut s, "approve", &json!({})).unwrap();
    apply(
        &mut s,
        "ready",
        &json!({"build":true,"access":true,"data":true,"target":true,"plugins":true}),
    )
    .unwrap();
    apply(
        &mut s,
        "manual",
        &json!({"case":1,"evidence":"200","status":"pass"}),
    )
    .unwrap();
    s
}

fn result(samples: Vec<u64>) -> ImportedAttempt {
    ImportedAttempt {
        key: "latency".into(),
        samples,
        k6: None,
        duration_ms: None,
        status: "pass".into(),
        evidence: "sample set".into(),
    }
}

#[test]
fn only_sufficient_jmeter_evidence_can_pass_latency() {
    let mut s = ready();
    let before = s.clone();
    assert!(apply(
        &mut s,
        "manual",
        &json!({"case":2,"status":"pass","evidence":"OK"})
    )
    .is_err());
    assert!(import_from(&mut s, "pw", vec![result(vec![1; 5])]).is_err());
    for samples in [vec![], vec![100; 4], vec![1, 2, 3, 4, 301]] {
        assert!(import_from(&mut s, "csv", vec![result(samples)]).is_err());
    }
    assert_eq!(s, before);
    let mut samples = vec![300; 19];
    samples.push(301);
    import_from(&mut s, "jtl", vec![result(samples)]).unwrap();
    assert_eq!(s["decision"], "Go");
    s["attempts"][1]["source"] = json!("manual");
    calculate(&mut s);
    assert_eq!(s["decision"], "No-go");
}

#[test]
fn rejected_batch_keeps_state_and_signoff() {
    let mut s = ready();
    apply(&mut s, "sign", &json!({"reason":"Release blocked","actor":"lead","actorRole":"lead"})).unwrap();
    let original = s.clone();
    let mut wrong = result(vec![200; 5]);
    wrong.key = "mandatory".into();
    assert!(import_from(&mut s, "csv", vec![result(vec![100; 5]), wrong]).is_err());
    assert_eq!(s, original);
    apply(&mut s, "invalidate", &json!({"reason":"target offline"})).unwrap();
    assert!(import_from(&mut s, "csv", vec![result(vec![100; 5])]).is_err());
}

#[test]
fn expired_or_wrong_case_waiver_never_unlocks_release() {
    let mut s = ready();
    let mut slow = result(vec![400; 5]);
    slow.status = "fail".into();
    import_from(&mut s, "csv", vec![slow]).unwrap();
    apply(
        &mut s,
        "waive",
        &json!({"case":2,"expires":"2099-01-01T00:00:00Z","reason":"accepted"}),
    )
    .unwrap();
    assert_eq!(s["decision"], "Conditional");
    assert!(apply(&mut s, "sign", &json!({"reason":"accepted","actor":"lead","actorRole":"lead"})).is_err());
    apply(&mut s, "closure_settings", &json!({"reason":"Track accepted risk","settings":{"conditions":[
        {"action":"Recheck latency","owner":"QA","due":"2099-01-01"}
    ]}})).unwrap();
    apply(&mut s, "sign", &json!({"reason":"accepted","actor":"lead","actorRole":"lead"})).unwrap();
    s["waivers"][0]["case"] = json!(1);
    calculate(&mut s);
    assert_eq!(s["decision"], "No-go");
    assert_eq!(s["signoff"], "");
    s["waivers"][0]["case"] = json!(2);
    s["waivers"][0]["expires"] = json!("2000-01-01T00:00:00Z");
    calculate(&mut s);
    assert_eq!(s["decision"], "No-go");
}

#[test]
fn requirement_analysis_blocks_approval_until_resolved() {
    let mut state = ready();
    revise(&mut state).unwrap();
    state["requirements"][0] = json!({"id":1,"title":"Legacy"});
    apply(
        &mut state,
        "requirement",
        &json!({"id":1,"acceptance":"200 OK","risk":"timeout","questions":"Retry policy?"}),
    )
    .unwrap();
    assert!(apply(&mut state, "approve", &json!({}))
        .unwrap_err()
        .contains("questions"));
    apply(
        &mut state,
        "requirement",
        &json!({"id":1,"questions":"","title":"Payment"}),
    )
    .unwrap();
    let expected = state["requirements"].clone();
    for (key, value) in [
        ("id", json!(1)),
        ("title", json!("Payment")),
        ("acceptance", json!("200 OK")),
        ("risk", json!("timeout")),
        ("questions", json!("")),
    ] {
        assert_eq!(expected[0][key], value);
    }
    assert_eq!(expected[0]["history"].as_array().unwrap().len(), 2);
    assert!(expected[0]["createdAt"].is_null());
    apply(&mut state, "approve", &json!({})).unwrap();
    assert!(apply(
        &mut state,
        "requirement",
        &json!({"id":1,"risk":"modified"})
    )
    .is_err());
    revise(&mut state).unwrap();
    assert_eq!(state["requirements"], expected);
    assert_eq!(state["cases"][0]["req"], 1);
}

#[test]
fn blocking_structured_clarification_prevents_baseline_approval() {
    let mut state = ready();
    revise(&mut state).unwrap();
    let mut clarification = json!({"id":1,"question":"Which fixture?","answer":"","context":"",
        "reference":"","status":"Open","blocking":true});
    apply(&mut state, "requirement", &json!({"id":1,"clarifications":[clarification]})).unwrap();
    assert!(apply(&mut state,"approve",&json!({})).unwrap_err().contains("questions"));
    assert!(state["closureChecks"].as_array().unwrap().iter().any(|row|
        row["rule"]=="Requirement questions" && row["status"]=="Blocking"));
    clarification["status"]=json!("Resolved");
    clarification["answer"]=json!("Use the local fixture.");
    apply(&mut state,"requirement",&json!({"id":1,"clarifications":[clarification]})).unwrap();
    apply(&mut state,"approve",&json!({})).unwrap();
}

#[test]
fn invalid_requirement_updates_are_atomic() {
    let mut state = new_state();
    apply(
        &mut state,
        "requirement",
        &json!({"title":"Order","risk":"a".repeat(4096)}),
    )
    .unwrap();
    let saved = state.clone();
    for invalid in [
        json!({"id":2,"title":"Unknown"}),
        json!({"id":1,"title":"Changed","acceptance":"a".repeat(4097)}),
        json!({"id":1,"questions":false}),
    ] {
        assert!(apply(&mut state, "requirement", &invalid).is_err());
        assert_eq!(state, saved);
    }
}

#[test]
fn scope_is_independent_of_plan_and_survives_revision() {
    let mut state = ready();
    state.as_object_mut().unwrap().remove("scope");
    let mut data = json!({"scope":{"objectives":"Check payment","included":"","excluded":"","assumptions":"","requirements":[1]}});
    assert!(apply(&mut state, "scope", &data).is_err());
    revise(&mut state).unwrap();
    apply(&mut state, "scope", &data).unwrap();
    assert_eq!(state["plan"], "Example");
    for ids in [json!([1, 1]), json!([999])] {
        data["scope"]["requirements"] = ids;
        assert!(apply(&mut state, "scope", &data).is_err());
    }
    apply(&mut state, "approve", &json!({})).unwrap();
    revise(&mut state).unwrap();
    assert_eq!(state["scope"]["requirements"], json!([1]));
}

#[test]
fn structured_scope_requires_reasons_measures_and_valid_exit_links() {
    let mut state = new_state();
    apply(&mut state, "planning", &json!({"section":"criteria","rows":[
        {"title":"Checkout verified","phase":"Exit","status":"Pending","notes":"Review checkout evidence"}
    ]})).unwrap();
    let exit = state["planning"]["criteria"][0]["id"].as_str()
        .map(str::to_owned).unwrap_or_else(|| "title:Checkout verified".into());
    let scope = json!({"objectives":"Check payment","included":"","excluded":"","assumptions":"","requirements":[],
        "exclusions":[{"item":"Mobile","reason":"Desktop-only release"}],
        "objectiveMeasures":[{"objective":"Complete checkout","measure":"All payment cases pass","exitCriterion":exit}],
        "assumptionReviews":[{"assumption":"Sandbox available","status":"Verified","evidence":"Access check"}]});
    apply(&mut state, "scope", &json!({"scope":scope})).unwrap();
    let saved = state.clone();
    for (field, value) in [
        ("exclusions", json!([{"item":"Mobile","reason":""}])),
        ("objectiveMeasures", json!([{"objective":"Checkout","measure":"","exitCriterion":exit}])),
        ("objectiveMeasures", json!([{"objective":"Checkout","measure":"All pass","exitCriterion":"unknown"}])),
        ("assumptionReviews", json!([{"assumption":"Available","status":"Unknown"}])),
    ] {
        let mut invalid = scope.clone();
        invalid[field] = value;
        assert!(apply(&mut state, "scope", &json!({"scope":invalid})).is_err());
        assert_eq!(state, saved);
    }
    apply(&mut state, "scope", &json!({"scope":{"objectives":"Changed narrative","included":"","excluded":"","assumptions":"","requirements":[]}})).unwrap();
    for field in ["exclusions", "objectiveMeasures", "assumptionReviews"] {
        assert_eq!(state["scope"][field], saved["scope"][field]);
    }
}

#[test]
fn planning_validation_is_atomic_and_preserves_legacy_data() {
    let mut s = ready();
    s.as_object_mut().unwrap().remove("planning");
    let q = json!({"title":"Safety","decision":"Exclude","notes":"No safety claims"});
    let payload = json!({"section":"quality","rows":[q]});
    assert!(apply(&mut s, "planning", &payload).is_err());
    revise(&mut s).unwrap();
    apply(&mut s, "planning", &payload).unwrap();
    assert_eq!(s["quality"]["Safety"], "No safety claims");
    assert_eq!(s["quality"]["Security"], "");
    let saved = s.clone();
    for (section, rows) in [
        ("other", json!([])),
        ("quality", json!([q, q])),
        (
            "resources",
            json!([{"title":"QA","owner":"A","hours":"NaN"}]),
        ),
        (
            "schedule",
            json!([{"title":"A","start":"2026-02-29","due":"2026-03-01","status":"Done"}]),
        ),
        (
            "deliverables",
            json!([{"title":"B","notes":"A","status":"Accepted"}]),
        ),
        ("types", json!([{"title":"C","notes":"A"}])),
        ("techniques", json!([{"title":"D","basis":"B","notes":"A"}])),
        (
            "mitigation",
            json!([{"title":"A","risk":"1:1","status":"Planned","notes":"A"}]),
        ),
        (
            "criteria",
            json!([{"title":"E","notes":"A","phase":"Exit","status":"Waived"}]),
        ),
    ] {
        assert!(
            apply(&mut s, "planning", &json!({"section":section,"rows":rows})).is_err(),
            "{section}"
        );
        assert_eq!(s, saved);
    }
    apply(&mut s, "approve", &json!({})).unwrap();
    revise(&mut s).unwrap();
    let mut persisted = s["planning"]["quality"][0].clone();
    assert!(uuid::Uuid::parse_str(persisted["id"].as_str().unwrap()).is_ok());
    persisted.as_object_mut().unwrap().remove("id");
    assert_eq!(persisted, payload["rows"][0]);
}

#[test]
fn mitigation_prevents_risk_id_reuse_until_unlinked() {
    let mut s = new_state();
    apply(&mut s,"requirement",&json!({"title":"Checkout","risks":[{"id":1,"title":"Timeout","description":"","category":"Functional","likelihood":1,"impact":2,"mitigation":"","status":"Open"}]})).unwrap();
    let data = json!({"section":"mitigation","rows":[{"risk":"1:1","title":"Retry","notes":"Add timeout handling","status":"Planned"}]});
    apply(&mut s, "planning", &data).unwrap();
    let remove = json!({"id":1,"risks":[]});
    assert!(apply(&mut s, "requirement", &remove).is_err());
    apply(
        &mut s,
        "planning",
        &json!({"section":"mitigation","rows":[]}),
    )
    .unwrap();
    apply(&mut s, "requirement", &remove).unwrap();
}

#[test]
fn archived_risk_links_cannot_multiply() {
    let mut s = new_state();
    apply(&mut s,"requirement",&json!({"title":"Checkout","risks":[{"id":1,"title":"Timeout","description":"","category":"Functional","likelihood":1,"impact":2,"mitigation":"","status":"Open"}]})).unwrap();
    let action = json!({"risk":"1:1","title":"Retry","notes":"Timeout","status":"Planned"});
    let mut data = json!({"section":"mitigation","rows":[action,action]});
    apply(&mut s, "planning", &data).unwrap();
    apply(
        &mut s,
        "requirements_bulk",
        &json!({"ids":[1],"archived":true}),
    )
    .unwrap();
    data["rows"][0]["title"] = json!("Log");
    apply(&mut s, "planning", &data).unwrap();
    data["rows"].as_array_mut().unwrap().push(action);
    assert!(apply(&mut s, "planning", &data).is_err());
    assert_eq!(s["planning"]["mitigation"].as_array().unwrap().len(), 2);
}

#[test]
fn legacy_plan_respects_reviewed_quality_decisions() {
    let mut s = ready();
    revise(&mut s).unwrap();
    apply(&mut s,"planning",&json!({"section":"quality","rows":[
        {"title":"Safety","decision":"Exclude","notes":"No safety claims"},
        {"title":"Security","decision":"Include","notes":"Access control","measure":"Only authorized users"}
    ]})).unwrap();
    let mut plan = json!({"plan":"Updated","build":"43","quality":s["quality"]});
    apply(&mut s, "plan", &plan).unwrap();
    let saved = s.clone();
    plan["quality"]["Safety"] = json!("Different reason");
    assert!(apply(&mut s, "plan", &plan).is_err());
    plan["quality"]["Safety"] = json!("No safety claims");
    plan["quality"]["Security"] = json!("Skip");
    assert!(apply(&mut s, "plan", &plan).is_err());
    assert_eq!(s, saved);
}

#[test]
fn catalog_validates_references_and_preserves_revisions() {
    let mut s = ready();
    s.as_object_mut().unwrap().remove("catalog");
    let id = uuid::Uuid::new_v4().to_string();
    let row = json!({"id":id,"title":"Test","notes":"Notes"});
    let mut suite = row.clone();
    suite["cases"] = json!("1,2");
    let payload = json!({"section":"suites","rows":[suite]});
    assert!(apply(&mut s, "catalog", &payload).is_err());
    let configuration = json!({"section":"configuration","rows":[row]});
    apply(&mut s, "catalog", &configuration).unwrap();
    let mut endpoint = row.clone();
    endpoint["environment"] = json!(id);
    endpoint["value"] = json!("Service reference");
    apply(
        &mut s,
        "catalog",
        &json!({"section":"endpoints","rows":[endpoint]}),
    )
    .unwrap();
    assert!(apply(
        &mut s,
        "catalog",
        &json!({"section":"configuration","rows":[]})
    )
    .is_err());
    revise(&mut s).unwrap();
    assert_eq!(s["catalog"]["configuration"][0], row);
    apply(&mut s, "catalog", &payload).unwrap();
    let before = s.clone();
    for cases in ["", "1,1", "1,3"] {
        suite["cases"] = json!(cases);
        assert!(apply(
            &mut s,
            "catalog",
            &json!({"section":"suites","rows":[suite]})
        )
        .is_err());
        assert_eq!(s, before);
    }
}

#[test]
fn catalog_lessons_and_manual_categories() {
    let mut s = ready();
    let mut run = json!({"case":1,"status":"pass","evidence":"Log","category":"Unrecognized"});
    assert!(apply(&mut s, "manual", &run).is_err());
    run["category"] = json!("API Testing");
    apply(&mut s, "manual", &run).unwrap();
    assert_eq!(s["attempts"][1]["category"], "API Testing");
    s["signoff"] = json!("Existing decision");
    personal_apply(&mut s,"catalog",&json!({"section":"lessons","rows":[{"id":uuid::Uuid::new_v4().to_string(),"title":"Lesson","notes":"Documented"}]})).unwrap();
    assert_eq!(s["signoff"], "Existing decision");
}

#[test]
fn repository_saves_procedure_with_case_atomically() {
    let mut state = new_state();
    apply(&mut state, "requirement", &json!({"title":"Cart"})).unwrap();
    let mut input = json!({"title":"Add item","gate":"optional","req":1,"expected":"One item","key":"cart","steps":"Click Add","preconditions":"Empty cart"});
    apply(&mut state, "case", &input).unwrap();
    assert_eq!(state["catalog"]["caseDetails"][0]["notes"], "Click Add");
    input["key"] = json!("second");
    input["expected"] = json!("");
    assert!(apply(&mut state, "case", &input).is_err());
    assert_eq!(rows(&state["catalog"]["caseDetails"]).len(), 1);
}

#[test]
fn defect_creation_timestamp_is_stable_and_optional_for_legacy_records() {
    let mut s = ready();
    apply(
        &mut s,
        "manual",
        &json!({"case":1,"evidence":"500","status":"fail"}),
    )
    .unwrap();
    apply(
        &mut s,
        "defect",
        &json!({"attempt":2,"title":"Server error"}),
    )
    .unwrap();
    let created = s["defects"][0]["createdAt"].clone();
    chrono::DateTime::parse_from_rfc3339(created.as_str().unwrap()).unwrap();
    apply(&mut s, "transition", &json!({"id":1})).unwrap();
    assert_eq!(s["defects"][0]["createdAt"], created);
    s["defects"][0].as_object_mut().unwrap().remove("createdAt");
    apply(&mut s, "transition", &json!({"id":1})).unwrap();
    assert!(s["defects"][0].get("createdAt").is_none());
}

#[test]
fn k6_release_rechecks_summary_without_inventing_samples() {
    let mut state = ready();
    let mut k6 = result(vec![]);
    k6.k6 = Some(K6Summary {
        requests: 5,
        p95_ms: 300.0,
        failure_rate: 0.0,
        thresholds_passed: true,
    });
    import_from(&mut state, "k6", vec![k6]).unwrap();
    assert_eq!(state["decision"], "Go");
    assert_eq!(state["attempts"][1]["samples"], json!([]));
    for (field, invalid) in [
        ("requests", json!(4)),
        ("p95Ms", json!(301.0)),
        ("failureRate", json!(0.1)),
        ("thresholdsPassed", json!(false)),
    ] {
        let mut changed = state.clone();
        changed["attempts"][1]["k6"][field] = invalid;
        calculate(&mut changed);
        assert_eq!(changed["decision"], "No-go");
    }
    state["attempts"][1]["source"] = json!("csv");
    calculate(&mut state);
    assert_eq!(state["decision"], "No-go");
}

#[test]
fn supporting_files_are_additive_and_bound_to_the_record() {
    let mut s = ready();
    let screenshot = "1234567890abcdef1234567890abcdef-result.png";
    let log = "0123456789abcdef0123456789abcdef-trace.log";
    apply(
        &mut s,
        "manual",
        &json!({"case":1,"status":"fail","evidence":"500","attachments":[screenshot]}),
    )
    .unwrap();
    apply(&mut s,"defect",&json!({"attempt":2,"title":"Server error","reproduction":"Open dashboard","attachments":[log]})).unwrap();
    apply(
        &mut s,
        "finding_files",
        &json!({"kind":"attempt","id":2,"attachments":[log]}),
    )
    .unwrap();
    apply(
        &mut s,
        "finding_files",
        &json!({"kind":"defect","id":1,"attachments":[screenshot]}),
    )
    .unwrap();
    assert_eq!(s["attempts"][1]["attachments"], json!([screenshot, log]));
    assert_eq!(s["defects"][0]["attachments"], json!([log, screenshot]));
    assert_eq!(s["defects"][0]["reproduction"], "Open dashboard");
    let before = s.clone();
    for input in [
        json!({"kind":"defect","id":1,"attachments":[log]}),
        json!({"kind":"attempt","id":2,"attachments":["../private"]}),
        json!({"kind":"attempt","id":99,"attachments":[log]}),
        json!({"kind":"defect","id":1,"attachments":[]}),
    ] {
        assert!(apply(&mut s, "finding_files", &input).is_err());
        assert_eq!(s, before);
    }
}

#[test]
fn delete_checks_legacy_ids_and_references_atomically() {
    let mut state = new_state();
    for title in ["A", "B"] {
        apply(&mut state, "requirement", &json!({"title":title})).unwrap();
    }
    state.as_object_mut().unwrap().remove("lastRequirementId");
    let remove = json!({"ids":[1,2]});
    for section in ["case", "scope", "catalog", "mitigation"] {
        let mut linked = state.clone();
        match section {
            "case" => apply(
                &mut linked,
                "case",
                &json!({"req":2,"title":"Check","key":"check","gate":"mandatory","expected":"OK"}),
            )
            .unwrap(),
            "scope" => linked["scope"]["requirements"] = json!([2]),
            "catalog" => linked["catalog"]["scenarios"] = json!([{"req":"2"}]),
            _ => linked["planning"]["mitigation"] = json!([{"risk":"2:1"}]),
        }
        let before = linked.clone();
        assert!(apply(&mut linked, "requirement_delete", &remove).is_err());
        assert_eq!(linked, before);
    }
    apply(&mut state, "requirement_delete", &remove).unwrap();
    apply(&mut state, "requirement", &json!({"title":"C"})).unwrap();
    assert_eq!(state["requirements"][0]["id"], 3);
}

#[test]
fn approved_edit_requires_retest_without_erasing_evidence() {
    let mut s = ready();
    s["approved"] = json!(false);
    let approval = json!({"id":1,"status":"Approved","description":"Login","source":"PRD","acceptance":"Valid accounts sign in"});
    for missing in ["description", "source", "acceptance"] {
        let mut incomplete = approval.clone();
        incomplete[missing] = json!(" ");
        let before = s.clone();
        assert!(apply(&mut s, "requirement", &incomplete).is_err());
        assert_eq!(s, before);
    }
    apply(&mut s, "requirement", &approval).unwrap();
    apply(&mut s, "requirement", &approval).unwrap();
    assert_eq!(s["requirements"][0]["status"], "Approved");
    apply(
        &mut s,
        "requirements_bulk",
        &json!({"ids":[1],"priority":"High"}),
    )
    .unwrap();
    assert_eq!(s["requirements"][0]["status"], "In Review");
    assert_eq!(s["cases"][0]["needsRetest"], true);
    assert_eq!(s["cases"][1]["needsRetest"], true);
    assert_eq!(s["metrics"]["passes"], 0);
    assert_eq!(s["attempts"][0]["status"], "pass");
    personal_apply(
        &mut s,
        "manual",
        &json!({"case":1,"status":"skipped","evidence":"Later","outcomeReason":"Retest scheduled for the next session"}),
    )
    .unwrap();
    assert_eq!(s["cases"][0]["needsRetest"], true);
    personal_apply(
        &mut s,
        "manual",
        &json!({"case":1,"status":"pass","evidence":"OK"}),
    )
    .unwrap();
    assert!(s["cases"][0]["needsRetest"].is_null());
    assert_eq!(s["cases"][1]["needsRetest"], true);
    assert_eq!(s["metrics"]["passes"], 1);
}

#[test]
fn requirement_bulk_edits_preserve_individual_tags_and_validate_each_row() {
    let mut s = new_state();
    for name in ["Login", "Signup"] {
        apply(&mut s, "requirement", &json!({"title":name, "tags":[name]})).unwrap();
    }
    apply(&mut s, "requirements_bulk", &json!({
        "ids":[1,2], "module":"Auth", "feature":"Accounts", "assignee":"Ayu", "addTag":"login"
    })).unwrap();
    let rows = &s["requirements"];
    assert_eq!(rows[0]["tags"], json!(["Login"]));
    assert_eq!(rows[1]["tags"], json!(["Signup","login"]));
    assert_eq!(rows[0]["module"], "Auth");
    assert_eq!(rows[1]["feature"], "Accounts");
    assert_eq!(rows[1]["assignee"], "Ayu");
    apply(&mut s, "requirements_bulk", &json!({"ids":[1,2], "removeTag":"LOGIN"})).unwrap();
    assert_eq!(s["requirements"][1]["tags"], json!(["Signup"]));
    let before = s.clone();
    assert!(apply(&mut s, "requirements_bulk", &json!({"ids":[1,2],"addTag":"a".repeat(129)})).is_err());
    assert_eq!(s, before);
}

#[test]
fn criterion_links_reject_unknown_cases_and_only_invalidate_related_evidence() {
    let mut state = ready();
    state["approved"] = json!(false);
    let mut row = json!({"id":1,"format":"Text","text":"Shows receipt","given":"","when":"","then":"","caseIds":[1]});
    let patch = |row: &V| json!({"id":1,"criteria":[row]});
    apply(&mut state, "requirement", &patch(&row)).unwrap();
    let before = state.clone();
    for invalid in [json!([1,1]), json!([999])] {
        row["caseIds"] = invalid;
        assert!(apply(&mut state, "requirement", &patch(&row)).is_err());
    }
    let invalid = json!({"req":1,"criterionId":2,"key":"unknown","title":"Missing","expected":"OK","gate":"mandatory"});
    assert!(apply(&mut state, "case", &invalid).is_err());
    assert_eq!(state, before);
    row["caseIds"] = json!([1]);
    row["text"] = json!("Shows order number");
    apply(&mut state, "requirement", &patch(&row)).unwrap();
    assert_eq!(state["cases"][0]["needsRetest"], true);
    assert!(state["cases"][1]["needsRetest"].is_null());
    assert_eq!(state["attempts"], before["attempts"]);
}

#[test]
fn a_release_requiring_two_signatures_needs_distinct_current_reviewers() {
    let mut s = ready();
    apply(&mut s, "closure_settings", &json!({
        "actor":"lead-1","reason":"Independent review","settings":{"requireDualSignature":true}
    })).unwrap();
    let first = json!({"actor":"lead-1","actorRole":"lead","reason":"First review"});
    apply(&mut s, "sign", &first).unwrap();
    assert_eq!(s["signoff"], "");
    assert_eq!(s["activeSignatures"].as_array().unwrap().len(), 1);
    assert!(apply(&mut s, "sign", &first).is_err());
    apply(&mut s, "sign", &json!({"actor":"lead-2","actorRole":"lead","reason":"Second review"})).unwrap();
    assert!(s["signoff"].as_str().unwrap().contains("lead-1 + lead-2"));
}
