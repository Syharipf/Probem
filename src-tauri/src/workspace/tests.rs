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
    p.lead("sign", json!({"reason":"Risk accepted"}));
    p.lead("snapshot", json!({}));
    let export = |p: &mut Project, kind: &str| {
        let path = p.tester("export", json!({"id":1,"kind":kind,"redacted":true}));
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
    assert_eq!(state["planning"]["resources"], payload["rows"]);
    assert_eq!(state["plan"], "Checkout");
    assert_eq!(state["build"], "42");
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
    for (kind, content) in [
        ("closure", "Add retry test"),
        ("cases", "Submit order"),
        ("runs", "API Testing"),
        ("defects", "QA"),
    ] {
        for redacted in [false, true] {
            let path = run("export", json!({"id":1,"kind":kind,"redacted":redacted}));
            let html = std::fs::read_to_string(path.as_str().unwrap()).unwrap();
            assert_eq!(html.contains(content), !redacted);
        }
    }
    run("backup", json!({}));
    run("catalog", json!({"section":"lessons","rows":[]}));
    run("restore", json!({"id":2}));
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
    accounts(&mut p.db, "lead", "add_account", &fake).unwrap();
    assert!(authorize(&p.db, "P1", token).is_err());
    assert_eq!(
        login(&mut p.db, "P1", &data, false).unwrap()["role"],
        "viewer"
    );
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
    login(
        &mut p.db,
        "P1",
        &json!({"role":"lead","password":"testing-pass","lead":"unique-lead-pass"}),
        true,
    )
    .unwrap();
    p.db.execute("UPDATE users SET role='lead:Syarif' WHERE role='lead'", [])
        .unwrap();
    let mut data = json!({"username":"syarif","password":"unique-lead-pass"});
    let session = login(&mut p.db, "P1", &data, false).unwrap();
    assert_eq!(session["username"], "Syarif");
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
        .any(|m| m["username"] == "Syarif" && m["role"] == "lead" && m["builtin"] == true));
    assert!(accounts(&mut p.db, "lead", "remove_account", &data).is_err());
    data["role"] = json!("tester");
    assert!(accounts(&mut p.db, "lead", "add_account", &data).is_err());
    data["username"] = json!("lead");
    assert!(login(&mut p.db, "P1", &data, false).is_err());
    data["username"] = json!("Syarif");
    data["personal"] = json!(true);
    login(&mut p.db, "P1", &data, false).unwrap();
}
