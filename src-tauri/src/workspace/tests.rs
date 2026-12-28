use super::*;
use serde_json::Value as V;
use tempfile::TempDir;

struct Project {
    root: TempDir,
    db: Connection,
}

const CSV: &str = include_str!("../../../docs/fixtures/catalog.csv");
const JTL: &str = include_str!("../../../docs/fixtures/catalog.jtl");
const PW: &str = include_str!("../../../docs/fixtures/playwright.json");
const JUNIT: &str = include_str!("../../../docs/fixtures/junit.xml");

fn checks() -> V {
    json!({"build":true,"access":true,"data":true,"target":true,"plugins":true})
}
fn upload(format: &str, raw: &str) -> V {
    json!({"format":format,"receipt":format,"raw":raw})
}

impl Project {
    fn new() -> Self {
        let root = tempfile::tempdir().unwrap();
        crate::projects::seed_test_projects(root.path());
        let db = open(root.path(), "P1").unwrap();
        Self { root, db }
    }
    fn state(&self) -> V {
        live(&self.db).unwrap()
    }
    fn call(&mut self, role: &str, op: &str, mut data: V) -> Result<V> {
        data["version"] = self.state()["version"].clone();
        perform(&mut self.db, self.root.path(), "P1", role, op, &data)
    }
    fn tester(&mut self, op: &str, data: V) -> V {
        self.call("tester", op, data).unwrap()
    }
    fn lead(&mut self, op: &str, data: V) -> V {
        self.call("lead", op, data).unwrap()
    }
    fn approved() -> Self {
        let mut p = Self::new();
        let mut plan = json!({"plan":"Smoke","build":"42","quality":{}});
        for q in QUALITY {
            plan["quality"][q] = json!("");
        }
        p.tester("plan", plan);
        p.tester("requirement", json!({"title":"Checkout"}));
        for (key, gate) in [
            ("manual", "mandatory"),
            ("Catalog", "latency"),
            ("chromium/cart.spec.ts/Checkout", "mandatory"),
            ("cart/cart.spec.ts/Checkout", "mandatory"),
        ] {
            p.tester(
                "case",
                json!({"req":1,"title":key,"expected":"OK","gate":gate,"key":key}),
            );
        }
        assert!(p.call("tester", "approve", json!({})).is_err());
        p.lead("approve", json!({}));
        p
    }
}

#[test]
fn credentials_and_denials_are_project_scoped() {
    let mut p = Project::new();
    let mut credentials =
        json!({"role":"tester","password":"tester-fixture","lead":"tester-fixture"});
    assert!(login(&mut p.db, "P1", &credentials, true).is_err());
    credentials["lead"] = json!("lead-fixture");
    let tester = login(&mut p.db, "P1", &credentials, true).unwrap();
    let token = tester["token"].as_str().unwrap();
    assert_eq!(authorize(&p.db, "P1", token).unwrap(), "tester");
    let other = open(p.root.path(), "P2").unwrap();
    assert!(authorize(&other, "P2", token).is_err());
    assert_eq!(
        list(&other, "SELECT * FROM history").unwrap()[0]["op"],
        "denied"
    );
    credentials["role"] = json!("lead");
    assert!(login(&mut p.db, "P1", &credentials, false).is_err());
    credentials["password"] = json!("lead-fixture");
    let lead = login(&mut p.db, "P1", &credentials, false).unwrap();
    assert_eq!(
        authorize(&p.db, "P1", lead["token"].as_str().unwrap()).unwrap(),
        "lead"
    );
    assert!(p
        .call("lead", "requirement", json!({"title":"Lead requirement"}))
        .is_ok());
    p.tester("draft", json!({"body":"Private"}));
    assert_eq!(read(&other).unwrap(), "");
}

#[test]
fn readiness_retest_and_revision() {
    let mut p = Project::approved();
    let fail = json!({"case":1,"status":"fail","evidence":"500"});
    assert!(p.call("tester", "manual", fail.clone()).is_err());
    assert!(p
        .call("tester", "requirement", json!({"title":"Other"}))
        .is_err());
    let mut bad = checks();
    bad["plugins"] = json!(false);
    assert!(p.call("lead", "ready", bad).is_err());
    p.lead("ready", checks());
    p.tester("manual", fail);
    p.tester("defect", json!({"attempt":1,"title":"Error"}));
    for status in ["triaged", "fixing", "ready-for-retest"] {
        p.tester("transition", json!({"id":1}));
        assert_eq!(p.state()["defects"][0]["status"], status);
    }
    p.tester("manual", json!({"case":1,"status":"pass","evidence":"200"}));
    let state = p.state();
    assert_eq!(state["attempts"][1]["retryOf"], 1);
    assert_eq!(state["attempts"][0]["status"], "fail");
    assert_eq!(state["defects"][0]["status"], "closed");
    assert_eq!(state["defects"][0]["retest"], 2);
    p.tester("revise", json!({}));
    let next = p.state();
    assert_eq!(next["revision"], 2);
    assert_eq!(next["ready"], false);
    assert_eq!(next["approved"], false);
    assert_eq!(next["attempts"], json!([]));
    assert_eq!(
        frozen(&p.db, "P1", &json!({"id":1}), "snapshot").unwrap()["state"],
        state
    );
}

#[test]
fn atomic_imports_waiver_and_immutable_exports() {
    let mut p = Project::approved();
    p.lead("ready", checks());
    let invalid = CSV.replace("# end", "1700000005000,250,Unmapped,true");
    let before = p.state();
    assert!(p.call("tester", "import", upload("csv", &invalid)).is_err());
    assert_eq!(p.state(), before);
    for (kind, data) in [("pw", PW), ("junit", JUNIT), ("csv", CSV)] {
        p.tester("import", upload(kind, data));
        let imported = p.state();
        p.tester("import", upload(kind, data));
        assert_eq!(p.state(), imported);
        assert!(p
            .call("tester", "import", upload(kind, &format!("{data}\n")))
            .unwrap_err()
            .contains("409"));
        assert_eq!(p.state(), imported);
    }
    assert_eq!(p.state()["attempts"][1]["retryOf"], 1);
    p.tester(
        "manual",
        json!({"case":1,"status":"pass","evidence":"private-canary"}),
    );
    assert_eq!(p.state()["decision"], "No-go");
    assert!(p
        .call(
            "lead",
            "waive",
            json!({"case":2,"reason":"expired","expires":"2001-01-01T00:00:00Z"})
        )
        .is_err());
    p.lead(
        "waive",
        json!({"case":2,"reason":"Accepted risk","expires":"2099-12-31T00:00:00Z"}),
    );
    assert_eq!(p.state()["decision"], "Conditional");
    p.lead("closure_settings", json!({"reason":"Track accepted risk","settings":{"conditions":[
        {"action":"Recheck latency","owner":"QA","due":"2099-12-31"}
    ]}}));
    p.lead("sign", json!({"reason":"Risk accepted"}));
    p.lead("snapshot", json!({}));
    let frozen = p.tester("read", json!({}));
    let snapshot = frozen["snapshots"][0]["id"].clone();
    let export = |p: &mut Project, kind: &str| {
        let path = p.tester("export", json!({"id":snapshot,"kind":kind,"redacted":true}));
        let html = std::fs::read_to_string(path.as_str().unwrap()).unwrap();
        assert!(!html.contains("private-canary"));
        assert!(html.contains("<html"));
        html
    };
    let kinds = ["plan", "rtm", "cases", "runs", "defects", "closure"];
    let docs = kinds.map(|kind| export(&mut p, kind));
    p.tester("import", upload("jtl", JTL));
    assert_eq!(p.state()["decision"], "No-go");
    assert_eq!(p.state()["signoff"], "");
    for (kind, html) in kinds.into_iter().zip(docs) {
        assert_eq!(export(&mut p, kind), html);
    }
}

#[test]
fn report_preview_is_session_bound_and_retains_one_immutable_source() {
    let mut p = Project::approved();
    p.lead("ready", checks());
    let version = p.state()["version"].clone();
    let preview = import_review::review(&mut p.db, "tester-one", "junit", JUNIT, &version).unwrap();
    let id = preview["id"].as_str().unwrap();
    assert!(preview["rows"].as_array().is_some_and(|rows| !rows.is_empty()));
    assert_eq!(preview["duplicate"], Value::Null);
    assert!(import_review::content(&p.db, "tester-two", id, &version, "junit").is_err());
    assert!(import_review::content(&p.db, "tester-one", id, &version, "cypress").is_err());
    assert_eq!(import_review::content(&p.db, "tester-one", id, &version, "junit").unwrap(), JUNIT);
    let mut data = json!({"format":"junit","receipt":"ci-result","reportBuild":"42","raw":JUNIT,"retainReport":true});
    p.tester("import", data.clone());
    let saved = p.state();
    let job = saved["attempts"][0]["reportJob"].as_i64().unwrap();
    assert_eq!(import_review::report(&p.db, job).unwrap(), JUNIT);
    assert!(import_review::content(&p.db, "tester-one", id, &saved["version"], "junit").is_err());
    let replay = p.tester("import", data.clone());
    assert!(replay.as_str().unwrap().contains("Replayed"));
    data["receipt"] = json!("a-different-receipt");
    assert!(p.call("tester", "import", data).unwrap_err().contains("identical report"));
    assert_eq!(p.state(), saved);
}

#[test]
fn embedded_playwright_artifacts_are_scoped_to_the_source_report() {
    let mut p = Project::approved();
    p.lead("ready", checks());
    let mut report: Value = serde_json::from_str(PW).unwrap();
    report["suites"][0]["specs"][0]["tests"][0]["results"][0]["attachments"] = json!([
        {"contentType":"image/png","body":"iVBORw0KGgo="},
        {"contentType":"application/zip","body":"UEsDBA=="},
        {"contentType":"application/zip","path":"/tmp/private.zip"},
        {"contentType":"text/html","body":"SGVsbG8="}
    ]);
    p.tester("import", json!({"format":"pw","receipt":"with-artifacts","raw":report.to_string(),"retainReport":true}));
    let job=p.state()["attempts"][0]["reportJob"].as_i64().unwrap();
    let artifacts = import_review::artifacts(&p.db, job).unwrap();
    assert_eq!(artifacts.iter().map(|item|item.mime).collect::<Vec<_>>(),vec!["image/png","application/zip"]);
    assert!(artifacts[0].name.contains("screenshot.png"));
    assert!(import_review::artifacts(&p.db, job + 10).is_err());
}

#[test]
fn corrupted_backup_preserves_live_data() {
    let mut p = Project::new();
    p.tester("draft", json!({"body":"first"}));
    p.lead("backup", json!({}));
    p.tester("draft", json!({"body":"second"}));
    p.lead("restore", json!({"id":1}));
    assert_eq!(read(&p.db).unwrap(), "first");
    p.tester("draft", json!({"body":"third"}));
    p.db.execute("UPDATE frozen SET body='{}' WHERE id=1", [])
        .unwrap();
    let current = p.state();
    assert!(p.call("lead", "restore", json!({"id":1})).is_err());
    assert_eq!(p.state(), current);
    assert_eq!(read(&p.db).unwrap(), "third");
}

#[test]
fn backup_restores_receipts_and_rejects_stale_updates() {
    let mut p = Project::approved();
    p.lead("ready", checks());
    let stale = p.state()["version"].clone();
    p.tester("import", upload("pw", PW));
    let old_request = json!({"version":stale,"case":1,"status":"pass","evidence":"stale"});
    assert!(perform(
        &mut p.db,
        p.root.path(),
        "P1",
        "tester",
        "manual",
        &old_request
    )
    .is_err());
    p.lead("backup", json!({}));
    p.tester("import", upload("junit", JUNIT));
    p.lead("restore", json!({"id":1}));
    assert_eq!(p.state()["ready"], false);
    p.lead("ready", checks());
    let restored = p.state();
    assert_eq!(rows(&restored["attempts"]).len(), 2);
    p.tester("import", upload("pw", PW));
    assert_eq!(p.state(), restored);
    p.tester("import", upload("junit", JUNIT));
    assert_eq!(rows(&p.state()["attempts"]).len(), 3);
}

#[test]
fn concurrent_replay_writes_one_canonical_batch() {
    let mut project = Project::approved();
    project.lead("ready", checks());
    let mut request = upload("pw", PW);
    request["version"] = project.state()["version"].clone();
    let root = project.root.path();
    let start = std::sync::Barrier::new(2);
    let submit = || {
        let mut connection = open(root, "P1").unwrap();
        start.wait();
        perform(&mut connection, root, "P1", "tester", "import", &request).unwrap()
    };
    let replies = std::thread::scope(|scope| {
        let other = scope.spawn(submit);
        [submit(), other.join().unwrap()]
    });
    assert_eq!(
        replies
            .iter()
            .filter(|reply| reply.as_str().unwrap().starts_with("Replayed"))
            .count(),
        1
    );
    assert_eq!(project.state()["attempts"].as_array().unwrap().len(), 2);
}

#[test]
fn details_are_versioned_and_cannot_forge_audit_fields() {
    let mut p = Project::new();
    let result = p.tester(
        "requirement",
        json!({"title":" Checkout ","createdAt":"never","history":[{}],"archived":true}),
    );
    assert_eq!(result, json!({"id":1,"version":p.state()["version"]}));
    let created = &p.state()["requirements"][0];
    assert_eq!(created["kind"], "Functional");
    assert_eq!(created["status"], "Draft");
    assert_eq!(created["priority"], "Medium");
    assert_eq!(created["archived"], false);
    assert_eq!(created["history"][0]["changes"]["title"], "Checkout");
    assert_eq!(created["createdAt"], created["history"][0]["at"]);
    assert!(chrono::DateTime::parse_from_rfc3339(created["createdAt"].as_str().unwrap()).is_ok());
    let token = format!("{}-proof.png", "a".repeat(32));
    let update = json!({"id":1,"kind":"Business Rule","priority":"Critical","module":"Orders","source":"PRD","assignee":"Sam","description":"Order total","attachments":[token]});
    p.tester("requirement", update.clone());
    p.tester("requirement", update);
    let saved = p.state();
    let history = &saved["requirements"][0]["history"];
    assert_eq!(history.as_array().unwrap().len(), 2);
    assert_eq!(history[1]["actor"], "tester");
    assert_eq!(history[1]["changes"]["priority"], "Critical");
    assert_eq!(
        history[1]["changes"]["attachments"],
        json!([token]).to_string()
    );
    assert_eq!(history[1]["version"], 2);
    for bad in [
        json!({"id":1,"kind":"X"}),
        json!({"id":1,"attachments":["../secret"]}),
        json!({"id":1,"status":"Overridden"}),
        json!({"id":1,"module":0}),
    ] {
        assert!(p.call("tester", "requirement", bad).is_err());
    }
    assert_eq!(saved, p.state());
}

#[test]
fn import_by_id_updates_only_present_fields_and_guards_against_collisions() {
    let mut p = Project::new();
    p.lead("requirement", json!({"title":"Old","module":"Cart"}));
    let saved = p.state();
    for items in [
        json!([{"id":1,"title":"First"},{"id":1,"title":"Second"}]),
        json!([{"title":"New"},{"id":2,"title":"Collision"}]),
        json!([{"id":1,"title":"First"},{"title":"  "}]),
    ] {
        assert!(p.call("lead", "requirements_import", json!({"items":items,"updateExisting":true})).is_err());
        assert_eq!(p.state(), saved);
    }
    p.lead("requirements_import", json!({"items":[{"id":1,"title":"Updated"},{"title":"New"}],"updateExisting":true}));
    let state = p.state();
    assert_eq!(state["requirements"][0]["module"], "Cart");
    assert_eq!(state["requirements"][0]["title"], "Updated");
    assert_eq!(state["requirements"][1]["title"], "New");
}

#[test]
fn import_and_bulk_operations_are_atomic_and_scoped() {
    let mut p = Project::new();
    let import = json!({"items":[{"title":"A"},{"title":"B","kind":"Non-Functional"}]});
    assert!(p
        .call("viewer", "requirements_import", import.clone())
        .is_err());
    p.lead("requirements_import", import.clone());
    let saved = p.state();
    for (op, data) in [
        (
            "requirements_import",
            json!({"items":[{"title":"C"},{"title":"  "}]}),
        ),
        (
            "requirements_import",
            json!({"items":[{"id":1,"title":"Overwrite"}]}),
        ),
        (
            "requirements_bulk",
            json!({"ids":[1,99],"status":"Approved"}),
        ),
        (
            "requirements_bulk",
            json!({"ids":[1,2],"priority":"Invalid"}),
        ),
    ] {
        assert!(p.call("tester", op, data).is_err());
        assert_eq!(p.state(), saved);
    }
    let bulk = json!({"ids":[1,2],"status":"In Review","priority":"High"});
    assert!(p
        .call("developer", "requirements_bulk", bulk.clone())
        .is_err());
    p.lead("requirements_bulk", bulk);
    for item in rows(&p.state()["requirements"]) {
        assert_eq!(item["status"], "In Review");
        assert_eq!(item["priority"], "High");
    }
    p.tester("requirements_bulk", json!({"ids":[1],"archived":true}));
    assert_eq!(p.state()["metrics"]["total"], 1);
    let case = json!({"req":1,"title":"A","expected":"B","gate":"mandatory","key":"X"});
    assert!(p.call("tester", "case", case.clone()).is_err());
    p.tester("requirements_bulk", json!({"ids":[1],"archived":false}));
    p.tester("case", case);
    assert!(p
        .call(
            "tester",
            "requirements_bulk",
            json!({"ids":[1],"archived":true})
        )
        .is_err());
    let mut locked = Project::approved();
    assert!(locked
        .call("tester", "requirements_import", import)
        .is_err());
    assert!(locked
        .call(
            "tester",
            "requirements_bulk",
            json!({"ids":[1],"priority":"High"})
        )
        .is_err());
}

#[test]
fn personal_projects_open_directly_and_preserve_protected_data_on_conversion() {
    let mut p = Project::new();
    assert_eq!(authorize(&p.db, "P1", "").unwrap(), "personal");
    p.call("personal", "requirement", json!({"title":"Invoice"}))
        .unwrap();
    assert_eq!(
        p.state()["requirements"][0]["history"][0]["actor"],
        "Personal"
    );
    p.call("personal", "ready", checks()).unwrap();
    assert_ne!(p.state()["approved"], true);
    let credentials = json!({"role":"tester","password":"tester-fixture","lead":"lead-fixture"});
    login(&mut p.db, "P1", &credentials, true).unwrap();
    assert!(authorize(&p.db, "P1", "").is_err());
    let mut conversion = json!({"role":"tester","password":"tester-fixture","personal":true});
    assert!(login(&mut p.db, "P1", &conversion, false).is_err());
    conversion["role"] = json!("lead");
    assert!(login(&mut p.db, "P1", &conversion, false).is_err());
    assert!(authorize(&p.db, "P1", "").is_err());
    conversion["password"] = json!("lead-fixture");
    login(&mut p.db, "P1", &conversion, false).unwrap();
    let db = open(p.root.path(), "P1").unwrap();
    assert_eq!(authorize(&db, "P1", "").unwrap(), "personal");
    assert_eq!(live(&db).unwrap()["requirements"][0]["title"], "Invoice");
}

#[test]
fn requirement_metadata_and_dependency_graph_are_validated_atomically() {
    let mut p = Project::new();
    p.tester("requirement", json!({"title":"First"}));
    p.tester(
        "requirement",
        json!({"title":"Second","dependencies":[1],"kind":"Constraint"}),
    );
    p.tester("requirement",json!({"title":"Third","kind":"Interface","feature":"Login","category":"Security","sourceType":"PRD","status":"Deferred","tags":[" auth ","web"],"dependencies":[2]}));
    let state = p.state();
    let row = &state["requirements"][2];
    assert_eq!(row["tags"], json!(["auth", "web"]));
    assert_eq!(row["sourceType"], "PRD");
    assert_eq!(row["history"][0]["changes"]["category"], "Security");
    assert_eq!(row["history"][0]["changes"]["feature"], "Login");
    for invalid in [
        json!({"id":1,"dependencies":[3]}),
        json!({"id":1,"dependencies":[1]}),
        json!({"id":2,"dependencies":[1,1]}),
        json!({"id":2,"dependencies":[0]}),
        json!({"id":2,"dependencies":[99]}),
        json!({"id":2,"tags":["Web","web"]}),
        json!({"id":2,"tags":[" "]}),
        json!({"id":2,"sourceType":"unknown"}),
    ] {
        assert!(p.call("tester", "requirement", invalid).is_err());
    }
    assert_eq!(p.state(), state);
    p.tester("requirement", json!({"id":3,"tags":[],"dependencies":[]}));
    assert_eq!(p.state()["requirements"][2]["dependencies"], json!([]));
}

#[test]
fn acceptance_criteria_patch_keeps_legacy_data_and_compact_history() {
    let mut p = Project::new();
    p.tester(
        "requirement",
        json!({"title":"Checkout","acceptance":"legacy"}),
    );
    assert_eq!(p.state()["requirements"][0]["criteria"], json!([]));
    let text = json!({"id":1,"format":"Text","text":"Show receipt","given":"","when":"","then":""});
    let gwt =
        json!({"id":2,"format":"Gherkin","text":"","given":"Cart","when":"Pay","then":"Success"});
    p.tester("requirement", json!({"id":1,"criteria":[text,gwt]}));
    p.tester("requirement", json!({"id":1,"module":"Payments"}));
    let state = p.state();
    let item = &state["requirements"][0];
    assert_eq!(item["acceptance"], "legacy");
    assert_eq!(item["criteria"], json!([text, gwt]));
    assert_eq!(
        item["history"][1]["changes"]["criteria"],
        "Acceptance criteria updated (2 total)"
    );
    for (field, value) in [
        ("id", json!(0)),
        ("id", json!(-1)),
        ("id", json!(1.5)),
        ("id", json!(9007199254740992_u64)),
        ("format", json!("Invalid")),
        ("text", json!("   ")),
        ("then", json!("é".repeat(2049))),
    ] {
        let mut invalid = text.clone();
        invalid[field] = value;
        assert!(p
            .call(
                "tester",
                "requirement",
                json!({"id":1,"criteria":[invalid]})
            )
            .is_err());
    }
    for key in ["given", "when", "then"] {
        let mut invalid = gwt.clone();
        invalid[key] = json!(" ");
        assert!(p
            .call(
                "tester",
                "requirement",
                json!({"id":1,"criteria":[invalid]})
            )
            .is_err());
    }
    let many: Vec<_> = (1..=101)
        .map(|id| {
            let mut value = text.clone();
            value["id"] = json!(id);
            value
        })
        .collect();
    for invalid in [json!([text, text]), json!(many), json!(null)] {
        assert!(p
            .call("tester", "requirement", json!({"id":1,"criteria":invalid}))
            .is_err());
    }
    assert_eq!(p.state(), state);
    p.tester("requirement", json!({"id":1,"criteria":[]}));
    assert_eq!(p.state()["requirements"][0]["criteria"], json!([]));
}

#[test]
fn risk_patch_checks_scores_and_preserves_legacy_risk() {
    let mut p = Project::new();
    p.tester("requirement", json!({"title":"Checkout","risk":"legacy"}));
    assert_eq!(p.state()["requirements"][0]["risks"], json!([]));
    let risk = json!({"id":1,"title":" Duplicate charge ","description":" Retry ","category":"Functional","likelihood":1,"impact":5,"mitigation":" Idempotency ","status":"Mitigating"});
    p.tester("requirement", json!({"id":1,"risks":[risk]}));
    p.tester("requirement", json!({"id":1,"module":"Payments"}));
    let state = p.state();
    let item = &state["requirements"][0];
    assert_eq!(item["risk"], "legacy");
    assert_eq!(item["risks"][0]["title"], "Duplicate charge");
    assert_eq!(item["risks"][0]["description"], "Retry");
    assert_eq!(item["risks"][0]["mitigation"], "Idempotency");
    assert_eq!(
        item["history"][1]["changes"]["risks"],
        "Risks updated (1 total)"
    );
    for (field, value) in [
        ("id", json!(0)),
        ("id", json!(-1)),
        ("id", json!(9007199254740992_u64)),
        ("title", json!("   ")),
        ("status", json!("Invalid")),
        ("category", json!("Invalid")),
        ("likelihood", json!(0)),
        ("likelihood", json!(6)),
        ("impact", json!(0)),
        ("impact", json!(6)),
        ("impact", json!(1.5)),
        ("description", json!("é".repeat(2049))),
        ("mitigation", json!("a".repeat(4097))),
    ] {
        let mut invalid = risk.clone();
        invalid[field] = value;
        assert!(p
            .call("tester", "requirement", json!({"id":1,"risks":[invalid]}))
            .is_err());
    }
    let many: Vec<_> = (1..=101)
        .map(|id| {
            let mut value = risk.clone();
            value["id"] = json!(id);
            value
        })
        .collect();
    for invalid in [json!([risk, risk]), json!(many), json!(null)] {
        assert!(p
            .call("tester", "requirement", json!({"id":1,"risks":invalid}))
            .is_err());
    }
    assert_eq!(p.state(), state);
    p.tester("requirement", json!({"id":1,"risks":[]}));
    assert_eq!(p.state()["requirements"][0]["risks"], json!([]));
}

#[test]
fn testability_checks_are_optional_validated_and_audited() {
    let mut p = Project::new();
    p.tester("requirement", json!({"title":"Login"}));
    let initial = &p.state()["requirements"][0];
    assert_eq!(initial["testability"], json!({"checks":{},"notes":""}));
    assert!(initial["history"][0]["changes"]
        .get("testability")
        .is_none());
    p.tester("requirement",json!({"id":1,"testability":{"checks":{"clarity":"Pass","environment":"Blocked","data":"NA"},"notes":"  Missing test server  "}}));
    let state = p.state();
    let item = &state["requirements"][0];
    assert_eq!(item["testability"]["notes"], "Missing test server");
    assert_eq!(
        item["history"][1]["changes"]["testability"],
        "clarity: Pass, data: NA, environment: Blocked, Notes updated"
    );
    for invalid in [
        json!(null),
        json!([{}, ""]),
        json!({"checks":{},"notes":"","other":true}),
        json!({"checks":{"unknown":"Pass"},"notes":""}),
        json!({"checks":{"data":"Skipped"},"notes":""}),
        json!({"checks":{"data":true},"notes":""}),
        json!({"checks":[],"notes":""}),
        json!({"checks":{},"notes":123}),
        json!({"checks":{},"notes":"é".repeat(2049)}),
    ] {
        assert!(p
            .call(
                "tester",
                "requirement",
                json!({"id":1,"testability":invalid})
            )
            .is_err());
    }
    assert_eq!(p.state(), state);
    p.tester(
        "requirement",
        json!({"id":1,"testability":{"checks":{"clarity":"Pass","environment":"Pass"},"notes":""}}),
    );
    p.tester("requirement", json!({"id":1,"module":"Accounts"}));
    let current = &p.state()["requirements"][0];
    assert_eq!(
        current["testability"]["checks"],
        json!({"clarity":"Pass","environment":"Pass"})
    );
    assert_eq!(
        current["history"][2]["changes"]["testability"],
        "data: Unchecked, environment: Pass, Notes cleared"
    );
}

#[test]
fn clarification_edits_preserve_server_timestamps_and_legacy_questions() {
    let mut p = Project::new();
    p.tester(
        "requirement",
        json!({"title":"Checkout","questions":"legacy"}),
    );
    assert_eq!(p.state()["requirements"][0]["clarifications"], json!([]));
    let mut first = json!({"id":1,"question":"  Currency? ","answer":"","context":" EUR ","reference":" PRD ","status":"Open","blocking":true,"createdAt":"fake","updatedAt":"fake"});
    let mut second = first.clone();
    second["id"] = json!(2);
    second["question"] = json!("Taxes?");
    p.tester(
        "requirement",
        json!({"id":1,"clarifications":[first,second]}),
    );
    let before = p.state();
    let rows = &before["requirements"][0]["clarifications"];
    assert_eq!(rows[0]["question"], "Currency?");
    assert_eq!(rows[0]["context"], "EUR");
    assert_eq!(rows[0]["reference"], "PRD");
    assert_eq!(rows[0]["createdAt"], rows[0]["updatedAt"]);
    chrono::DateTime::parse_from_rfc3339(rows[0]["createdAt"].as_str().unwrap()).unwrap();
    for (field, value) in [
        ("id", json!(0)),
        ("id", json!(-1)),
        ("id", json!(9007199254740992_u64)),
        ("question", json!("  ")),
        ("status", json!("Answered")),
        ("status", json!("Resolved")),
        ("status", json!("Invalid")),
        ("blocking", json!("true")),
        ("context", json!("é".repeat(2049))),
    ] {
        let mut invalid = first.clone();
        invalid[field] = value;
        assert!(p
            .call(
                "tester",
                "requirement",
                json!({"id":1,"clarifications":[invalid]})
            )
            .is_err());
    }
    let many: Vec<_> = (1..=101)
        .map(|id| {
            let mut value = first.clone();
            value["id"] = json!(id);
            value
        })
        .collect();
    for invalid in [json!([first, first]), json!(many), json!(null)] {
        assert!(p
            .call(
                "tester",
                "requirement",
                json!({"id":1,"clarifications":invalid})
            )
            .is_err());
    }
    assert_eq!(p.state(), before);
    first["status"] = json!("Answered");
    first["answer"] = json!(" Euro ");
    p.tester(
        "requirement",
        json!({"id":1,"clarifications":[second,first]}),
    );
    let item = &p.state()["requirements"][0];
    assert_eq!(item["questions"], "legacy");
    assert_eq!(item["clarifications"][0], rows[1]);
    let edited = &item["clarifications"][1];
    assert_eq!(edited["answer"], "Euro");
    assert_eq!(edited["createdAt"], rows[0]["createdAt"]);
    assert_ne!(edited["updatedAt"], rows[0]["updatedAt"]);
    assert_eq!(
        item["history"][2]["changes"]["clarifications"],
        "#1 updated (Answered, blocking)"
    );
    first["status"] = json!("Resolved");
    p.tester("requirement", json!({"id":1,"clarifications":[first]}));
    assert_eq!(
        p.state()["requirements"][0]["history"][3]["changes"]["clarifications"],
        "#1 updated (Resolved, blocking), #2 removed"
    );
}

#[test]
fn personal_scope_persists_without_requirements() {
    let mut p = Project::new();
    let scope = json!({"objectives":"Verify checkout","included":"Cart","excluded":"Refunds","assumptions":"Sandbox","requirements":[]});
    p.call("personal", "scope", json!({"scope":scope})).unwrap();
    drop(p.db);
    let db = open(p.root.path(), "P1").unwrap();
    assert_eq!(live(&db).unwrap()["scope"], scope);
}

#[test]
fn planning_persists_under_project_role_and_version_checks() {
    let mut p = Project::new();
    let payload =
        json!({"section":"resources","rows":[{"title":"Regression","owner":"A","hours":"1.25"}]});
    assert!(p.call("viewer", "planning", payload.clone()).is_err());
    let mut stale = payload.clone();
    stale["version"] = p.state()["version"].clone();
    p.call("lead", "planning", payload.clone()).unwrap();
    assert!(perform(
        &mut p.db,
        p.root.path(),
        "P1",
        "personal",
        "planning",
        &stale
    )
    .is_err());
    let data = json!({"scope":{"objectives":"Verify","included":"","excluded":"","assumptions":"","requirements":[]},"plan":"Checkout","build":"42"});
    p.call("personal", "scope", data).unwrap();
    drop(p.db);
    let db = open(p.root.path(), "P1").unwrap();
    let state = live(&db).unwrap();
    let mut allocation = state["planning"]["resources"][0].clone();
    assert!(uuid::Uuid::parse_str(allocation["id"].as_str().unwrap()).is_ok());
    allocation.as_object_mut().unwrap().remove("id");
    assert_eq!(allocation, payload["rows"][0]);
    assert_eq!(state["plan"], "Checkout");
    assert_eq!(state["build"], "42");
}

#[test]
fn planning_baseline_keeps_original_dates_and_managed_acceptance() {
    let mut p = Project::new();
    p.tester("scope", json!({
        "scope":{"objectives":"Verify checkout","included":"","excluded":"","assumptions":"","requirements":[]},
        "plan":"Checkout smoke","build":"42"
    }));
    let mut milestone = json!({
        "title":"Smoke","start":"2029-01-08","due":"2029-01-08","status":"Planned"
    });
    p.tester("planning", json!({"section":"schedule","rows":[milestone]}));
    let first = p.state();
    assert!(p.call("tester","planning_approve",json!({"by":"QA"})).is_err());
    p.lead("planning_approve",json!({"by":"QA"}));
    milestone = first["planning"]["schedule"][0].clone();
    milestone["due"] = json!("2029-01-10");
    assert!(p.call("tester","planning",json!({"section":"schedule","rows":[milestone]})).is_err());
    milestone["shiftReason"] = json!("Wait for test data");
    p.tester("planning",json!({"section":"schedule","rows":[milestone]}));
    p.tester("planning",json!({"section":"deliverables","rows":[
        {"title":"QA report","status":"Accepted","notes":"Deliver to owner","evidence":"QA-1","documentVersion":"1.0"}
    ]}));
    let final_state = p.state();
    assert_eq!(final_state["planningBaseline"]["planning"]["schedule"][0]["due"],"2029-01-08");
    assert_eq!(final_state["planning"]["schedule"][0]["originalDue"],"2029-01-08");
    assert!(final_state["planningHistory"].as_array().unwrap().iter().any(|event|
        event["detail"].as_str().is_some_and(|s| s.contains("Wait for test data"))));
    assert_eq!(final_state["planning"]["deliverables"][0]["acceptedVersion"],
        final_state["version"].as_u64().unwrap().to_string());
}

#[test]
fn report_build_must_match_target_before_recording_evidence() {
    let mut p = Project::approved();
    p.lead("ready", checks());
    let mut payload = upload("csv", CSV);
    payload["reportBuild"] = json!("older-build");
    let before = p.state();
    assert!(p.call("tester", "import", payload.clone()).unwrap_err().contains("Report build"));
    assert_eq!(p.state(), before);
    payload["reportBuild"] = json!("42");
    p.tester("import", payload);
    assert_eq!(p.state()["attempts"][0]["build"], "42");
}

#[test]
fn development_case_batch_review_versions_and_data_sets() {
    let mut p=Project::new();
    p.tester("requirement",json!({"title":"Checkout"}));
    p.tester("requirement",json!({"id":1,"criteria":[
        {"id":1,"format":"Text","text":"Order is created","given":"","when":"","then":""}
    ]}));
    let dataset=uuid::Uuid::new_v4().to_string();
    p.tester("catalog",json!({"section":"datasets","rows":[{"id":dataset,"title":"Fixture",
        "notes":"Synthetic order","status":"Ready"}]}));
    let test=json!({"title":"Create order","req":1,"gate":"mandatory","testType":"functional","key":"check",
        "expected":"Order exists","steps":"Submit order","stepExpected":["Order exists"],
        "criterionIds":[1],"review":"Draft","datasetIds":[dataset]});
    let before=p.state();
    assert!(p.call("tester","case_batch",json!({"rows":[test,test]})).is_err());
    assert_eq!(p.state(),before);
    p.tester("case",test);
    assert_eq!(p.state()["requirements"][0]["criteria"][0]["caseIds"],json!([1]));
    p.call("personal","ready",checks()).unwrap();
    let result=json!({"case":1,"status":"pass","evidence":"Synthetic result","datasetId":dataset,"durationMs":2500});
    assert!(p.call("personal","manual",result.clone()).is_err());
    p.tester("case_update",json!({"id":1,"review":"In review"}));
    assert!(p.call("tester","case_update",json!({"id":1,"review":"Ready"})).is_err());
    p.lead("case_update",json!({"id":1,"review":"Ready"}));
    p.call("personal","manual",result).unwrap();
    assert_eq!(p.state()["attempts"][0]["caseVersion"],1);
    assert_eq!(p.state()["attempts"][0]["durationMs"],2500);
    p.tester("case_update",json!({"id":1,"expected":"Order totals match"}));
    let state=p.state();
    assert_eq!(state["cases"][0]["review"],"In review");
    assert_eq!(state["cases"][0]["version"],2);
    assert_eq!(state["cases"][0]["history"][0]["snapshot"]["expected"],"Order exists");
    assert_eq!(state["metrics"]["passes"],0);
}

#[test]
fn personal_cycle_from_repository_to_signed_report_and_restore() {
    let mut p = Project::new();
    let mut run = |op: &str, data: V| p.call("personal", op, data).unwrap();
    run("requirement", json!({"title":"Checkout"}));
    run(
        "scope",
        json!({"scope":{"objectives":"Smoke","included":"","excluded":"","assumptions":"","requirements":[1]},"plan":"Checkout flow","build":"42"}),
    );
    run(
        "case",
        json!({"req":1,"title":"Order","gate":"mandatory","key":"order","steps":"Submit order","preconditions":"","expected":"Confirmed"}),
    );
    run("approve", json!({}));
    run("ready", checks());
    run(
        "manual",
        json!({"case":1,"category":"API Testing","status":"fail","evidence":"Missing response"}),
    );
    run(
        "defect",
        json!({"attempt":1,"title":"No confirmation","severity":"High","owner":"QA"}),
    );
    for _ in 0..3 {
        run("transition", json!({"id":1}));
    }
    run(
        "manual",
        json!({"case":1,"category":"API Testing","status":"pass","evidence":"Confirmed"}),
    );
    run("sign", json!({"reason":"Verified"}));
    run(
        "catalog",
        json!({"section":"lessons","rows":[{"id":"13220f45-a670-4c7b-9447-a31d53782ac7","title":"Timeout","notes":"Add retry test"}]}),
    );
    let read = run("read", json!({}));
    assert_eq!(read["state"]["decision"], "Go");
    assert_eq!(read["state"]["defects"][0]["status"], "closed");
    assert!(read["state"]["signoff"]
        .as_str()
        .unwrap()
        .contains("Verified"));
    run("snapshot", json!({}));
    let snapshot = run("read", json!({}))["snapshots"][0]["id"].clone();
    for (kind, content) in [
        ("closure", "Add retry test"),
        ("cases", "Submit order"),
        ("runs", "API Testing"),
        ("defects", "QA"),
    ] {
        for redacted in [false, true] {
            let path = run("export", json!({"id":snapshot,"kind":kind,"redacted":redacted}));
            let html = std::fs::read_to_string(path.as_str().unwrap()).unwrap();
            assert_eq!(html.contains(content), !redacted);
        }
    }
    run("backup", json!({}));
    let backup = run("read", json!({}))["snapshots"][0]["id"].clone();
    run("catalog", json!({"section":"lessons","rows":[]}));
    run("restore", json!({"id":backup}));
    let read = run("read", json!({}));
    assert_eq!(read["state"]["catalog"]["lessons"][0]["title"], "Timeout");
    assert_eq!(read["state"]["ready"], false);
    assert_eq!(read["state"]["signoff"], "");
}

#[test]
fn personal_report_imports_preserve_sources_on_reopen() {
    let mut p = Project::new();
    p.call("personal", "requirement", json!({"title":"Checkout"}))
        .unwrap();
    let reports = [
        (
            "cypress",
            "cypress/cart/Checkout",
            r#"<testsuite name="cypress"><testcase classname="cart" name="Checkout"/></testsuite>"#,
        ),
        (
            "selenium",
            "selenium/cart/Checkout",
            r#"<testsuite name="selenium"><testcase classname="cart" name="Checkout"/></testsuite>"#,
        ),
        (
            "newman",
            "newman",
            r#"{"run":{"stats":{"requests":{"total":1,"failed":0},"assertions":{"total":1,"failed":0}},"failures":[],"executions":[{"body":"secret"}]}}"#,
        ),
        (
            "k6",
            "k6",
            r#"{"metrics":{"http_reqs":{"count":6},"http_req_duration":{"p(95)":10.1},"http_req_failed":{"value":0}}}"#,
        ),
        (
            "lighthouse",
            "lighthouse",
            r#"{"lighthouseVersion":"1","categories":{"accessibility":{"score":1,"auditRefs":[{"id":"a"}]}},"audits":{"a":{"scoreDisplayMode":"binary","score":1}}}"#,
        ),
        (
            "axe",
            "axe",
            r#"{"passes":[{"id":"a","nodes":[]}],"violations":[],"incomplete":[]}"#,
        ),
        (
            "zap",
            "zap",
            r#"{"site":[{"alerts":[{"riskcode":"2","name":"secret"}]}]}"#,
        ),
    ];
    for (name, key, _) in reports {
        let gate = if name == "k6" { "latency" } else { "mandatory" };
        p.call(
            "personal",
            "case",
            json!({"title":name,"gate":gate,"key":key,"req":1,"expected":"OK"}),
        )
        .unwrap();
    }
    p.call("personal", "ready", checks()).unwrap();
    for (format, _, raw) in reports {
        let file = upload(format, raw);
        p.call("personal", "import", file.clone()).unwrap();
        p.call("personal", "import", file).unwrap();
    }
    drop(p.db);
    let db = open(p.root.path(), "P1").unwrap();
    let state = live(&db).unwrap();
    let attempts = state["attempts"].as_array().unwrap();
    assert_eq!(attempts.len(), reports.len());
    assert_eq!(state["metrics"]["passes"], 6);
    assert_eq!(attempts[6]["status"], "fail");
    assert!(!state.to_string().contains("secret"));
    for (attempt, (format, _, _)) in attempts.iter().zip(reports) {
        assert_eq!(attempt["source"], format);
    }
}

#[test]
fn developer_can_prepare_retest_but_only_tester_can_record_it() {
    let mut p = Project::approved();
    p.lead("ready", checks());
    p.tester("manual", json!({"case":1,"status":"fail","evidence":"500"}));
    p.tester("defect", json!({"attempt":1,"title":"Error"}));
    let initial = p.state();
    for role in ["developer", "viewer"] {
        p.call(role, "read", json!({})).unwrap();
        assert!(check_project_access(role, "download_stage").is_ok());
        for op in [
            "run",
            "cancel",
            "repository_run",
            "runner_pin",
            "attach_requirement",
            "import",
            "approve",
            "waive",
            "sign",
            "backup",
            "snapshot",
            "restore",
            "revise",
            "invalidate",
            "defect",
            "manual",
            "draft",
        ] {
            assert!(check_project_access(role, op).is_err(), "{role} {op}");
        }
        assert!(p.call(role, "draft", json!({"body":"forbidden"})).is_err());
        assert!(p.call(role, "backup", json!({})).is_err());
    }
    assert!(p.call("viewer", "transition", json!({"id":1})).is_err());
    assert_eq!(p.state(), initial);
    for status in ["triaged", "fixing", "ready-for-retest"] {
        p.call("developer", "transition", json!({"id":1})).unwrap();
        assert_eq!(p.state()["defects"][0]["status"], status);
    }
    assert!(p.call("developer", "transition", json!({"id":1})).is_err());
    let retest = json!({"case":1,"status":"pass","evidence":"200"});
    assert!(p.call("developer", "manual", retest.clone()).is_err());
    p.tester("manual", retest);
    assert_eq!(p.state()["defects"][0]["status"], "closed");
}

#[test]
fn named_accounts_respect_role_and_revoke_existing_sessions() {
    let mut p = Project::new();
    let setup = json!({"role":"lead","lead":"unique-lead-pass","password":"testing-pass"});
    let lead = login(&mut p.db, "P1", &setup, true).unwrap();
    assert_eq!(lead["role"], "lead");
    assert!(authorize(&p.db, "P1", "").is_err());
    assert!(login(&mut p.db, "P1", &setup, true).is_err());
    let data = json!({"username":"Rani","password":"example-dev-pass","role":"developer"});
    for role in ["personal", "developer", "viewer", "tester"] {
        assert!(accounts(&mut p.db, role, "add_account", &data).is_err());
    }
    let list = accounts(&mut p.db, "lead", "add_account", &data).unwrap();
    assert_eq!(list.as_array().unwrap().len(), 3);
    assert!(!list.to_string().contains("hash"));
    let mut fake = data.clone();
    fake["role"] = json!("lead");
    assert!(accounts(&mut p.db, "lead", "add_account", &fake).is_err());
    let session = login(&mut p.db, "P1", &fake, false).unwrap();
    let token = session["token"].as_str().unwrap();
    assert_eq!(authorize(&p.db, "P1", token).unwrap(), "developer");
    fake["role"] = json!("viewer");
    assert!(accounts(&mut p.db, "lead", "add_account", &fake).is_err());
    assert!(accounts(
        &mut p.db,
        "lead",
        "remove_account",
        &json!({"username":"lead"})
    )
    .is_err());
    accounts(&mut p.db, "lead", "remove_account", &data).unwrap();
    assert!(authorize(&p.db, "P1", token).is_err());
    assert!(login(&mut p.db, "P1", &data, false).is_err());
    assert!(accounts(&mut p.db, "lead", "add_account", &fake).is_err());
    accounts(&mut p.db, "lead", "add_member", &json!({"username":"rani"})).unwrap();
    assert!(authorize(&p.db, "P1", token).is_err());
    assert_eq!(login(&mut p.db, "P1", &data, false).unwrap()["role"], "developer");
}

#[test]
fn password_change_is_scoped_to_signed_in_account_and_revokes_sessions() {
    let mut p = Project::new();
    let mut update =
        json!({"username":"lead","currentPassword":"previous-pass","password":"updated-pass"});
    assert!(change_password(&mut p.db, "P1", "", &update).is_err());
    let lead = login(
        &mut p.db,
        "P1",
        &json!({"role":"lead","lead":"unique-lead-pass","password":"testing-pass"}),
        true,
    )
    .unwrap();
    for role in ["lead", "tester", "developer", "viewer"] {
        check_project_access(role, "change_password").unwrap();
    }
    let mut data = json!({"username":"one","role":"viewer","password":"previous-pass"});
    accounts(&mut p.db, "lead", "add_account", &data).unwrap();
    let sign_in = |p: &mut Project| {
        login(&mut p.db, "P1", &data, false).unwrap()["token"]
            .as_str()
            .unwrap()
            .to_owned()
    };
    let a = sign_in(&mut p);
    let b = sign_in(&mut p);
    assert!(change_password(&mut p.db, "P2", &a, &update).is_err());
    update["currentPassword"] = json!("invalid-pass");
    assert!(change_password(&mut p.db, "P1", &a, &update).is_err());
    update["currentPassword"] = json!("previous-pass");
    assert_eq!(change_password(&mut p.db, "P1", &a, &update).unwrap(), true);
    for token in [a, b] {
        assert!(authorize(&p.db, "P1", &token).is_err());
    }
    assert_eq!(
        authorize(&p.db, "P1", lead["token"].as_str().unwrap()).unwrap(),
        "lead"
    );
    assert!(login(&mut p.db, "P1", &data, false).is_err());
    data["password"] = json!("updated-pass");
    assert_eq!(
        login(&mut p.db, "P1", &data, false).unwrap()["role"],
        "viewer"
    );
}

#[test]
fn named_lead_keeps_permissions_and_password() {
    let mut p = Project::new();
    use argon2::{password_hash::SaltString, Argon2, PasswordHasher};
    let hash = Argon2::default().hash_password(b"unique-lead-pass",
        &SaltString::generate(&mut rand_core::OsRng)).unwrap().to_string();
    p.db.execute("INSERT INTO users VALUES ('lead:Syarif',?)", [hash]).unwrap();
    let mut data = json!({"username":"syarif","password":"unique-lead-pass"});
    let session = login(&mut p.db, "P1", &data, false).unwrap();
    assert_eq!(session["username"], "syarif");
    assert_eq!(session["role"], "lead");
    assert_eq!(
        authorize(&p.db, "P1", session["token"].as_str().unwrap()).unwrap(),
        "lead"
    );
    let members = accounts(&mut p.db, "lead", "accounts", &json!({})).unwrap();
    assert!(members
        .as_array()
        .unwrap()
        .iter()
        .any(|m| m["username"] == "syarif" && m["role"] == "lead"));
    assert!(accounts(&mut p.db, "lead", "remove_account", &data).is_err());
    data["role"] = json!("tester");
    assert!(accounts(&mut p.db, "lead", "add_account", &data).is_err());
    data["username"] = json!("lead");
    assert!(login(&mut p.db, "P1", &data, false).is_err());
    data["username"] = json!("Syarif");
    data["personal"] = json!(true);
    login(&mut p.db, "P1", &data, false).unwrap();
}

#[test]
fn only_lead_can_delete_unlinked_requirements_without_reusing_ids() {
    let mut p = Project::new();
    let op = "requirement_delete";
    for title in ["A", "B", "C"] {
        p.tester("requirement", json!({"title":title}));
    }
    let remove = json!({"ids":[1,3]});
    for role in ["personal", "tester", "developer", "viewer"] {
        assert!(p.call(role, op, remove.clone()).is_err());
    }
    for ids in [json!([]), json!([1, 1]), json!([1, 99]), json!(["1"])] {
        assert!(p.call("lead", op, json!({"ids":ids})).is_err());
    }
    p.tester("requirements_bulk", json!({"ids":[3],"archived":true}));
    p.lead(op, remove);
    let state = p.state();
    assert_eq!(state["requirements"].as_array().unwrap().len(), 1);
    assert_eq!(state["requirements"][0]["id"], 2);
    let new = p.tester("requirement", json!({"title":"D","dependencies":[2]}));
    assert_eq!(new["id"], 4);
    assert!(p.call("lead", op, json!({"ids":[2]})).is_err());
    p.lead(op, json!({"ids":[2,4]}));
    assert_eq!(p.tester("requirement", json!({"title":"E"}))["id"], 5);
    let mut approved = Project::approved();
    assert!(approved
        .call("lead", op, json!({"ids":[1]}))
        .unwrap_err()
        .contains("baseline"));
}

#[test]
fn requirement_comment_is_attributed_and_survives_edits() {
    let mut p = Project::new();
    p.tester("requirement", json!({"title":"Checkout"}));
    p.tester("requirement", json!({"id":1,"comment":"  Any limits? ","actor":"fake"}));
    p.tester("requirement", json!({"id":1,"title":"Order"}));
    let state = p.state();
    let row = &state["requirements"][0];
    assert_eq!(row["comments"][0]["text"], "Any limits?");
    assert_eq!(row["comments"][0]["actor"], "tester");
    assert_eq!(row["history"].as_array().unwrap().len(), 2);
}

#[test]
fn outline_and_case_links_survive_workspace_round_trip() {
    let mut p = Project::new();
    p.tester("requirement", json!({"title":"Login"}));
    let ac = json!({"id":1,"format":"Gherkin","text":"","given":"x < 5 and y = <limit>",
        "when":"Submit","then":"Accepted","examples":[["limit"],["2"],["4"]]});
    p.tester("requirement", json!({"id":1,"criteria":[ac]}));
    p.tester("case", json!({"req":1,"criterionId":1,"key":"login","title":"Login","expected":"Accepted",
        "steps":"Submit","preconditions":"x < 5 and y = 2","gate":"mandatory"}));
    let state = p.state();
    let saved = &state["requirements"][0]["criteria"][0];
    assert_eq!(saved["caseIds"],json!([1]));
    assert_eq!(saved["examples"],ac["examples"]);
    assert_eq!(state["catalog"]["caseDetails"][0]["notes"],"Submit");
}

#[test]
fn blocker_clarification_preserves_discussion_and_promotes_answer_once() {
    let mut p = Project::new();
    p.tester("requirement", json!({"title":"Checkout"}));
    assert!(p.call("tester", "requirement",
        json!({"id":1,"testability":{"checks":{"data":"Blocked"},"notes":" "}})).is_err());
    p.tester("requirement", json!({"id":1,"testability":{
        "checks":{"data":"Blocked"},"notes":"Prepare refund fixture",
        "owner":"QA Ops","dueDate":"2026-12-28"
    }}));
    p.tester("requirement", json!({"id":1,"clarifyBlocker":true}));
    let initial = p.state();
    let question = &initial["requirements"][0]["clarifications"][0];
    assert_eq!(question["assignee"], "QA Ops");
    assert_eq!(question["dueDate"], "2026-12-28");
    assert_eq!(question["blocking"], true);
    assert!(p.call("tester", "requirement", json!({"id":1,"clarifyBlocker":true})).is_err());
    assert!(p.call("tester", "requirement", json!({"id":1,"promoteClarification":1})).is_err());

    p.tester("requirement", json!({"id":1,"clarificationReply":{"questionId":1,"text":"Use dry run data"}}));
    let mut resolved = question.clone();
    resolved["answer"] = json!("Refund fixture contains one eligible order");
    resolved["status"] = json!("Resolved");
    p.tester("requirement", json!({"id":1,"clarifications":[resolved]}));
    p.tester("requirement", json!({"id":1,"promoteClarification":1}));
    let saved = p.state();
    let row = &saved["requirements"][0];
    assert_eq!(row["criteria"][0]["text"], "Refund fixture contains one eligible order");
    assert_eq!(row["clarifications"][0]["criterionId"], 1);
    assert_eq!(row["clarifications"][0]["replies"][0]["text"], "Use dry run data");
    assert_eq!(row["testability"]["checks"], json!({}));
    assert_eq!(row["testability"]["notes"], "Prepare refund fixture");
    assert!(p.call("tester", "requirement", json!({"id":1,"promoteClarification":1})).is_err());
    assert_eq!(p.state(), saved);
}

#[test]
fn risk_scores_and_case_links_validate_and_testability_resets_on_content() {
    let mut p = Project::new();
    p.tester("requirement", json!({"title":"A"}));
    p.tester("requirement", json!({"title":"B"}));
    for (i,key) in ["a","b"].iter().enumerate() {
        p.tester("case", json!({"req":i+1,"title":"Test","expected":"OK","gate":"mandatory","key":key}));
    }
    let risk = json!({"id":1,"title":"Data loss","description":"","category":"Data","likelihood":1,"impact":5,
        "mitigation":"Backup","status":"Mitigating","residualLikelihood":1,"residualImpact":2,
        "owner":"Ayu","dueDate":"2028-02-29","caseIds":[1]});
    p.tester("requirement", json!({"id":1,"risks":[risk]}));
    let mut saved = p.state()["requirements"][0]["risks"][0].clone();
    let history = saved.as_object_mut().unwrap().remove("scoreHistory").unwrap();
    assert_eq!(history[0]["score"], 5);
    assert_eq!(history[0]["residual"], 2);
    assert_eq!(saved, risk);
    for (key,value) in [("caseIds",json!([2])),("caseIds",json!([1,1])),
        ("residualImpact",json!(null)),("dueDate",json!("2026-02-31"))] {
        let mut invalid = risk.clone();
        invalid[key] = value;
        assert!(p.call("tester","requirement",json!({"id":1,"risks":[invalid]})).is_err());
    }
    p.tester("requirement", json!({"id":1,"testability":{"checks":{"clarity":"Pass"},"notes":"Reviewed"}}));
    p.tester("requirement", json!({"id":1,"assignee":"Team A"}));
    assert_eq!(p.state()["requirements"][0]["testability"]["checks"]["clarity"], "Pass");
    p.tester("requirement", json!({"id":1,"description":"New behavior"}));
    assert_eq!(p.state()["requirements"][0]["testability"]["checks"], json!({}));
}

#[test]
fn register_acceptance_is_authorized_and_records_rating_changes() {
    let mut p = Project::new();
    p.tester("requirement", json!({"title":"Checkout"}));
    let mut risk = json!({"id":1,"title":"Timeout","description":"","category":"Functional",
        "likelihood":2,"impact":5,"mitigation":"Retry","status":"Open"});
    p.tester("requirement", json!({"id":1,"risks":[risk]}));
    let mut direct = risk.clone();
    direct["status"] = json!("Accepted");
    assert!(p.call("tester", "requirement", json!({"id":1,"risks":[direct]})).is_err());
    let mut acceptance = json!({"id":1,"riskId":1,"by":"Release owner","reason":"Monitor next build","until":"2020-01-01"});
    assert!(p.call("lead","risk_accept",acceptance.clone()).is_err());
    acceptance["until"] = json!((chrono::Local::now().date_naive() + chrono::Duration::days(30)).to_string());
    assert!(p.call("tester","risk_accept",acceptance.clone()).is_err());
    p.lead("risk_accept", acceptance);
    let saved = p.state()["requirements"][0]["risks"][0].clone();
    assert_eq!(saved["status"],"Accepted");
    assert_eq!(saved["acceptance"]["by"],"lead");
    risk["status"] = json!("Accepted");
    risk["impact"] = json!(4);
    p.tester("requirement",json!({"id":1,"risks":[risk]}));
    let saved = p.state()["requirements"][0]["risks"][0].clone();
    assert_eq!(saved["status"],"Open");
    assert!(saved["acceptance"].is_null());
    assert_eq!(saved["scoreHistory"][0]["score"],10);
    assert_eq!(saved["scoreHistory"][1]["score"],8);
}

#[test]
fn failed_build_defect_can_become_risk_and_previous_trace_is_preserved() {
    let mut p = Project::approved();
    p.lead("ready", checks());
    p.tester("manual",json!({"case":1,"status":"fail","evidence":"Timeout"}));
    p.tester("defect",json!({"attempt":1,"title":"Checkout timeout","severity":"High"}));
    p.tester("risk_from_defect",json!({"defectId":1}));
    assert!(p.call("tester","risk_from_defect",json!({"defectId":1})).is_err());
    let state = p.state();
    assert_eq!(state["requirements"][0]["risks"][0]["defectId"],1);
    assert_eq!(state["requirements"][0]["risks"][0]["caseIds"],json!([1]));
    assert_eq!(state["attempts"][0]["build"],"42");
    assert!(p.call("viewer","trace_previous",json!({})).unwrap().is_null());
    p.lead("revise",json!({}));
    let prior = p.call("viewer","trace_previous",json!({})).unwrap();
    assert_eq!(prior["revision"],1);
    assert_eq!(prior["build"],"42");
    assert_eq!(prior["attempts"][0]["status"],"fail");
    assert_eq!(prior["items"][0]["risks"][0]["defectId"],1);
}

#[test]
fn shared_questions_validate_project_links_and_keep_decision_time() {
    let mut p = Project::new();
    p.tester("requirement",json!({"title":"Login"}));
    p.tester("requirement",json!({"title":"Reset"}));
    let mut q = json!({"id":1,"question":"Account expiry?","context":"","answer":"30 days",
        "reference":"","blocking":true,"status":"Resolved","decidedBy":"PM","requirementIds":[99]});
    assert!(p.call("tester","requirement",json!({"id":1,"clarifications":[q]})).is_err());
    q["requirementIds"] = json!([2]);
    p.tester("requirement",json!({"id":1,"clarifications":[q]}));
    let first = p.state()["requirements"][0]["clarifications"][0].clone();
    assert!(first["resolvedAt"].is_string());
    q["context"] = json!("Applies to password reset");
    p.tester("requirement",json!({"id":1,"clarifications":[q]}));
    assert_eq!(p.state()["requirements"][0]["clarifications"][0]["resolvedAt"],first["resolvedAt"]);
}

#[test]
fn planning_criteria_review_preserves_team_baseline_and_requires_lead_waiver() {
    let mut p = Project::approved();
    p.tester("revise", json!({}));
    p.tester("planning", json!({
        "section":"criteria","rows":[
            {"title":"Review audit","phase":"Exit","notes":"Check the audit","status":"Pending"}
        ]
    }));
    p.lead("approve", json!({}));
    let mut row = p.state()["planning"]["criteria"][0].clone();
    row["status"] = json!("Met");
    row["evidence"] = json!("Audit reviewed");
    p.tester("planning", json!({"section":"criteria","rows":[row.clone()]}));
    assert_eq!(p.state()["approved"], true);
    let mut changed = row.clone();
    changed["title"] = json!("New exit condition");
    assert!(p.call("tester","planning",json!({"section":"criteria","rows":[changed]})).is_err());
    row["status"] = json!("Waived");
    row["waiverReason"] = json!("Approved exception");
    row["waiverBy"] = json!("QA Lead");
    row["waiverUntil"] = json!("2999-12-31");
    let request = json!({"section":"criteria","rows":[row.clone()]});
    assert!(p.call("tester","planning",request.clone()).is_err());
    p.lead("planning",request);
    assert_eq!(p.state()["planning"]["criteria"][0]["status"],"Waived");
    assert_eq!(p.state()["approved"],true);
    row["waiverUntil"] = json!("2000-01-01");
    assert!(p.call("lead","planning",json!({"section":"criteria","rows":[row]})).is_err());
}

#[test]
fn one_installation_session_resolves_memberships_and_revocation() {
    let mut p = Project::new();
    let mut second = open(p.root.path(), "P2").unwrap();
    accounts(&mut p.db, "lead", "add_account", &json!({
        "username":"rani","role":"tester","password":"tester-password"
    })).unwrap();
    let sign_in = json!({"username":"rani","password":"tester-password"});
    let session = login(&mut p.db, "P1", &sign_in, false).unwrap();
    let token = session["token"].as_str().unwrap();
    assert!(authorize(&second, "P2", token).is_err());
    accounts(&mut second, "lead", "add_member", &json!({"username":"rani"})).unwrap();
    assert_eq!(resume(&second, "P2", token).unwrap()["role"], "tester");

    let desktop_ci = mcp_grant(&mut second, "P2", token, "ci_issue", &json!({})).unwrap();
    let ci = format!("ci:{}", desktop_ci["token"].as_str().unwrap());
    assert_eq!(ci_access(&second, &ci).unwrap(), "tester");
    assert!(ci_access(&p.db, &ci).is_err());
    assert!(mcp_access(&second, Some(&ci), true).is_err());

    let host_scope = "host:fixture:P2";
    let web = login(&mut second, host_scope, &sign_in, false).unwrap();
    let web_token = web["token"].as_str().unwrap();
    assert!(authorize(&second, "P2", web_token).is_err());
    assert!(authorize(&second, host_scope, token).is_err());
    assert_eq!(authorize(&second, host_scope, web_token).unwrap(), "tester");

    accounts(&mut p.db, "owner", "set_role", &json!({"username":"rani","role":"viewer"})).unwrap();
    assert!(authorize(&p.db, "P1", token).is_err());
    assert!(authorize(&second, host_scope, web_token).is_err());
    assert!(ci_access(&second, &ci).is_err());
    assert_eq!(login(&mut second, "P2", &sign_in, false).unwrap()["role"], "viewer");
}

#[test]
fn critical_risk_waits_for_an_independent_authenticated_pm() {
    let mut p = Project::new();
    p.tester("requirement", json!({"title":"Checkout"}));
    p.tester("requirement", json!({"id":1,"risks":[{
        "id":1,"title":"Data loss","description":"","category":"Data",
        "likelihood":4,"impact":5,"mitigation":"","status":"Open"
    }]}));
    crate::accounts::enroll_owner(&mut p.db, "owner-fixture", "owner-password").unwrap();
    accounts(&mut p.db, "owner", "add_account", &json!({"username":"pm-fixture","role":"pm","password":"product-password"})).unwrap();
    let owner = login(&mut p.db, "P1", &json!({"username":"owner-fixture","password":"owner-password"}), false).unwrap();
    let pm = login(&mut p.db, "P1", &json!({"username":"pm-fixture","password":"product-password"}), false).unwrap();
    let mut apply_as = |session: &V, op, mut data: V| {
        data["version"] = live(&p.db).unwrap()["version"].clone();
        perform_account(&mut p.db, p.root.path(), "P1", session["token"].as_str().unwrap(), op, &data)
    };
    apply_as(&owner, "risk_accept", json!({"id":1,"riskId":1,"reason":"Mitigation expires next cycle","until":"2099-01-01","actor":"forged"})).unwrap();
    assert!(apply_as(&owner, "risk_endorse", json!({"id":1,"riskId":1,"note":"Same identity","actor":"forged"})).is_err());
    apply_as(&pm, "risk_endorse", json!({"id":1,"riskId":1,"note":"Business decision recorded"})).unwrap();
    let state = p.state();
    let risk = &state["requirements"][0]["risks"][0];
    assert_eq!(risk["status"], "Accepted");
    assert_eq!(risk["acceptance"]["approvals"][0]["role"], "pm");
    assert_ne!(risk["acceptance"]["by"], "forged");
}

#[test]
fn concurrent_demotions_keep_a_permanent_lead() {
    let dir = tempfile::tempdir().unwrap();
    let root = dir.path();
    let mut db = crate::accounts::open(root).unwrap();
    let one = crate::accounts::add_account(&mut db, "P1", "first", "first-password", "lead").unwrap();
    let two = crate::accounts::add_account(&mut db, "P1", "second", "second-password", "lead").unwrap();
    let barrier = std::sync::Barrier::new(2);
    let count = std::thread::scope(|scope| {
        let jobs = [one.id, two.id].map(|id| {
            let barrier = &barrier;
            scope.spawn(move || {
                let mut db = crate::accounts::open(root).unwrap();
                barrier.wait();
                crate::accounts::set_role(&mut db, "P1", &id, "tester").is_ok()
            })
        });
        jobs.into_iter().map(|job| usize::from(job.join().unwrap())).sum::<usize>()
    });
    assert_eq!(count, 1);
}

#[test]
fn assignment_inbox_is_private_persistent_and_transactional() {
    let mut p = Project::approved();
    p.lead("ready", checks());
    p.tester("manual", json!({"case":1,"status":"fail","evidence":"500"}));
    let lead = login(&mut p.db, "P1", &json!({
        "role":"lead","lead":"lead-fixture","password":"tester-fixture"
    }), true).unwrap();
    let admin = lead["token"].as_str().unwrap();
    let tester = login(&mut p.db, "P1", &json!({
        "username":"tester","password":"tester-fixture"
    }), false).unwrap();
    let token = tester["token"].as_str().unwrap();
    let root = p.root.path();
    let run = |db: &mut Connection, user: &str, op: &str, mut data: V| {
        data["version"] = workspace_version(db)?;
        perform_account(db, root, "P1", user, op, &data)
    };
    let members = run(&mut p.db, token, "assignable_members", json!({})).unwrap();
    let recipient = &members.as_array().unwrap().iter().find(|m| m["username"]=="tester").unwrap()["id"];
    let before = p.state();
    assert!(run(&mut p.db, admin, "defect", json!({
        "attempt":1,"title":"Error","assigneeId":"foreign"
    })).is_err());
    assert_eq!(before, p.state());
    run(&mut p.db, admin, "defect", json!({
        "attempt":1,"title":"Error","assigneeId":recipient
    })).unwrap();
    run(&mut p.db, admin, "defect_update", json!({"id":1,"assigneeId":recipient})).unwrap();
    run(&mut p.db, admin, "defect_update", json!({"id":1,"owner":"Legacy"})).unwrap();
    assert_eq!(p.state()["defects"][0]["assigneeId"], *recipient);
    p.db = open(root, "P1").unwrap();
    let inbox = run(&mut p.db, token, "notifications", json!({})).unwrap();
    assert_eq!(inbox.as_array().unwrap().len(), 1);
    assert_eq!(inbox[0]["title"], "Error");
    assert_eq!(inbox[0]["defectId"], 1);
    assert_eq!(crate::accounts::inbox(&p.db, "P2", recipient.as_str().unwrap()).unwrap(), json!([]));
    assert_eq!(run(&mut p.db, admin, "notifications", json!({"accountId":recipient})).unwrap(), json!([]));
    let dismiss = json!({"id":inbox[0]["id"]});
    run(&mut p.db, admin, "notification_dismiss", dismiss.clone()).unwrap();
    assert_eq!(run(&mut p.db, token, "notifications", json!({})).unwrap(), inbox);
    run(&mut p.db, token, "notification_dismiss", dismiss).unwrap();
    assert_eq!(run(&mut p.db, token, "notifications", json!({})).unwrap(), json!([]));
    run(&mut p.db, admin, "defect_update", json!({"id":1,"assigneeId":null})).unwrap();
    assert!(p.state()["defects"][0].get("assigneeId").is_none());
    p.db.execute("UPDATE acct.memberships SET role='viewer' WHERE account_id=?", [recipient.as_str().unwrap()]).unwrap();
    assert!(run(&mut p.db, token, "assignable_members", json!({})).is_err());
    assert!(run(&mut p.db, token, "defect_update", json!({"id":1,"assigneeId":recipient})).is_err());
    p.db.execute("DELETE FROM acct.memberships WHERE account_id=?", [recipient.as_str().unwrap()]).unwrap();
    assert!(run(&mut p.db, token, "notifications", json!({})).is_err());
    assert!(run(&mut p.db, admin, "defect_update", json!({"id":1,"assigneeId":recipient})).is_err());
}
