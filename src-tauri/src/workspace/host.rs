//! Team-only access to an existing portable workspace. Browser sessions never
//! authorize desktop commands, even when both run in the same process.
use super::*;
use crate::portable;
use rusqlite::OpenFlags;

fn catalog(section: &str) -> bool {
    matches!(
        section,
        "caseDetails" | "sharedSteps"
            | "scenarios"
            | "suites"
            | "lessons"
            | "devices"
            | "tools"
            | "dependencies"
            | "configuration"
    )
}

fn redact(mut state: Value, requirements: &str) -> Value {
    if !state.is_object() {
        return state;
    }
    if let Some(entries) = state["catalog"].as_object_mut() {
        entries.retain(|key, _| catalog(key));
    }
    if let Some(fields) = state.as_object_mut() {
        fields.remove("httpRequests");
        if let Some(runs) = fields.get_mut("testRuns").and_then(Value::as_array_mut) {
            for run in runs {
                if let Some(fields) = run.as_object_mut() {
                    fields.remove("drafts");
                }
            }
        }
    }
    for key in ["attempts", "defects", requirements] {
        if let Some(rows) = state[key].as_array_mut() {
            for row in rows {
                row["attachments"] = json!([]);
                if key == requirements {
                    row["history"] = json!([]);
                }
                if key == "attempts" && row["source"] != "manual" {
                    if row["source"] == "lighthouse" {
                        if let Some(score) = row["evidence"].as_str()
                            .and_then(|e| e.strip_prefix("Lighthouse · Automated accessibility score "))
                            .and_then(|e| e.split_whitespace().next())
                            .and_then(|value| value.parse::<f64>().ok())
                            .filter(|value| (0.0..=1.0).contains(value)) {
                            row["lighthouseAccessibility"] = json!(score * 100.0);
                        }
                    }
                    row["evidence"] = json!("");
                }
                if key == "attempts" {
                    if let Some(fields) = row.as_object_mut() {
                        fields.remove("environment");
                        fields.remove("reportJob");
                        fields.remove("importReceipt");
                    }
                }
            }
        }
    }
    state
}

fn shared(state: Value) -> Value {
    let mut state = redact(state, "requirements");
    if let Some(cases) = state["assurance"]["cases"].as_array_mut() {
        for case in cases {
            for node in case["nodes"].as_array_mut().into_iter().flatten() {
                if let Some(refs) = node["refs"].as_array_mut() {
                    for reference in refs {
                        if let Some(fields) = reference.as_object_mut() { fields.remove("attachmentId"); }
                    }
                }
            }
            if let Some(snapshots) = case["snapshots"].as_array_mut() {
                for snapshot in snapshots {
                    if let Some(sources) = snapshot["sources"].as_object_mut() {
                        for rows in sources.values_mut().filter_map(Value::as_array_mut) {
                            for row in rows {
                                if let Some(fields) = row.get_mut("ref").and_then(Value::as_object_mut) { fields.remove("attachmentId"); }
                            }
                        }
                    }
                }
            }
        }
    }
    json!({"state":state,"history":[],"snapshots":[],"draft":"","quality":QUALITY})
}

fn connect(root: &Path, folder: &Path) -> Result<(Connection, String)> {
    let dir = folder.join(".probem");
    let project = portable::portable_id(&dir)?;
    if !portable::database(&dir)? {
        return Err("Missing workspace database".into());
    }
    let db = Connection::open_with_flags(
        dir.join("workspace.sqlite"),
        OpenFlags::SQLITE_OPEN_READ_WRITE | OpenFlags::SQLITE_OPEN_NOFOLLOW,
    )
    .map_err(sql)?;
    crate::accounts::attach(&db, root)?;
    db.execute_batch("PRAGMA trusted_schema=OFF; PRAGMA busy_timeout=3000;")
        .map_err(sql)?;
    Ok((db, project))
}

pub fn validate(folder: &Path) -> Result<()> {
    let dir = folder.join(".probem");
    portable::portable_id(&dir)?;
    if !portable::database(&dir)? {
        return Err("Missing workspace database".into());
    }
    Ok(())
}

pub fn dispatch(root: &Path, folder: &Path, op: &str, token: &str, data: &Value) -> Result<Value> {
    let (mut db, project) = connect(root, folder)?;
    let session = format!(
        "host:{}:{project}",
        folder.to_str().ok_or("Invalid folder")?
    );
    if op.starts_with("passkey_")
        || matches!(op, "join" | "resume" | "guest_profile" | "guest_logout")
    {
        return auth::guest_access(&mut db, &session, op, token, data);
    }
    if op == "login" {
        // Never forward setup or personal-mode flags from the network.
        return login(
            &mut db,
            &session,
            &json!({"username":data["username"],"password":data["password"]}),
            false,
        );
    }
    if token.is_empty() {
        return Err("Sign in to this project".into());
    }
    let role = authorize(&db, &session, token).inspect_err(|reason| {
        audit_denial(&db, token, op, Channel::Host, reason);
    })?;
    if op == "session_resume" { return resume(&db, &session, token); }
    if op == "switch_role" { return switch_role(&db, &session, token, data); }
    rbac::require(&role, op, Channel::Host).inspect_err(|reason| {
        audit_denial(&db, token, op, Channel::Host, reason);
    })?;
    match op {
        "access" => {
            let tx = db.transaction().map_err(sql)?;
            let value = auth::access(&tx, token, crate::rbac::Channel::Host)?;
            Ok(value)
        }
        "mcp_status" | "mcp_issue" | "mcp_revoke" => auth::grant(&mut db, &session, token, op, data, true),
        "accounts" | "add_account" | "remove_account" | "add_member" | "set_role"
        | "delegate_lead" | "clear_delegation" => {
            require_member_admin(&db, &session, token)?;
            let result = accounts(&mut db, &role, op, data)
                .inspect_err(|reason| audit_denial(&db, token, op, Channel::Host, reason))?;
            if op != "accounts" { audit_action(&db, token, op, Channel::Host, true, "")?; }
            Ok(result)
        }
        "change_password" => change_password(&mut db, &session, token, data),
        "logout" | "version" | "read" => {
            let tx = db.transaction().map_err(sql)?;
            authorize(&tx, &session, token)?;
            match op {
                "logout" => {
                    logout(token)?;
                    Ok(Value::Null)
                }
                "version" => workspace_version(&tx),
                _ => Ok(shared(live(&tx)?)),
            }
        }
        "assignable_members" | "notifications" | "notification_dismiss"
        | "plan" | "scope" | "planning" | "planning_approve" | "planning_comment" | "planning_template" | "catalog" | "requirement" | "requirement_delete"
        | "requirements_bulk" | "case" | "case_update" | "case_batch" | "manual" | "defect" | "defect_update" | "transition" | "approve"
        | "ready" | "risk_accept" | "risk_endorse" | "risk_from_defect" | "trace_previous" | "coverage_trend" | "assurance" | "closure_approval" | "environment_event" => {
            if !data.is_object() || (op == "catalog" && !catalog(field(data, "section")?)) {
                return Err("Unsupported workspace change".into());
            }
            let mut input = data.clone();
            if let Some(files) = input.as_object_mut().unwrap().remove("attachments") {
                if files != json!([]) {
                    return Err("Manage local files in the desktop app".into());
                }
            }
            let result = perform_inner(
                &mut db,
                folder,
                &project,
                Caller::Host(&session, token),
                op,
                &input,
            ).inspect_err(|reason| audit_denial(&db, token, op, Channel::Host, reason))?;
            Ok(match op {
                "trace_previous" => redact(result, "items"),
                "coverage_trend" => json!(result.as_array().into_iter().flatten().cloned()
                    .map(|entry|redact(entry,"items")).collect::<Vec<_>>()),
                _ => result,
            })
        }
        _ => Err("Command unavailable on the web".into()),
    }
}

#[test]
fn host_rechecks_team_permissions() {
    let tmp = tempfile::tempdir().unwrap();
    let folder = tmp.path();
    crate::projects::seed_test_projects(folder);
    let mut db = open(folder, "P1").unwrap();
    let path = data_dir(&db).unwrap().to_owned();
    let passwords = json!({"role":"lead","password":"tester-pass","lead":"secret-lead"});
    login(&mut db, "P1", &passwords, true).unwrap();
    drop(db);
    let dir = folder.join(".probem");
    std::fs::rename(path, &dir).unwrap();
    std::fs::write(dir.join("project.json"), r#"{"version":1,"id":"P1"}"#).unwrap();
    validate(folder).unwrap();
    let run = |op, token: &str, data: Value| dispatch(folder, folder, op, token, &data);
    assert!(run("read", "", json!({})).is_err());
    let user = run(
        "login",
        "",
        json!({"username":"tester","password":"tester-pass"}),
    )
    .unwrap();
    let token = user["token"].as_str().unwrap();
    assert_eq!(run("version", token, json!({})).unwrap(), 0);
    assert_eq!(run("assignable_members", token, json!({})).unwrap().as_array().unwrap().len(), 2);
    assert_eq!(run("notifications", token, json!({})).unwrap(), json!([]));
    assert_eq!(run("notification_dismiss", token, json!({"id":1})).unwrap(), true);
    for op in ["backup", "approve", "mcp_issue", "add_account", "setup"] {
        assert!(run(op, token, json!({})).is_err());
    }
    let lead = run(
        "login",
        "",
        json!({"username":"lead","password":"secret-lead","personal":true}),
    )
    .unwrap();
    let admin = lead["token"].as_str().unwrap();
    let lead_grant = run("mcp_issue", admin, json!({"write":true})).unwrap();
    let lead_secret = lead_grant["token"].as_str().unwrap();
    let reply = crate::mcp::http_reply(
        folder, folder,
        lead_secret,
        json!({
            "jsonrpc":"2.0","id":1,"method":"tools/list"
        }),
    )
    .unwrap()
    .unwrap();
    for name in [
        "probem_add_requirement",
        "probem_transition_defect",
        "probem_record_manual",
    ] {
        assert!(reply["result"]["tools"]
            .as_array()
            .unwrap()
            .iter()
            .any(|tool| tool["name"] == name));
    }
    let guest = json!({"username":"bob","password":"guest-pass","role":"viewer"});
    run("add_account", admin, guest.clone()).unwrap();
    let viewer = run("login", "", guest.clone()).unwrap();
    let reader = viewer["token"].as_str().unwrap();
    run("read", reader, json!({})).unwrap();
    assert!(run("requirement", reader, json!({"title":"Denied"})).is_err());
    let (db, _) = connect(folder, folder).unwrap();
    assert!(run("mcp_issue", reader, json!({"write":true})).is_err());
    let grant = run("mcp_issue", reader, json!({"write":false})).unwrap();
    let secret = grant["token"].as_str().unwrap();
    assert!(secret.starts_with("r_"));
    assert!(mcp_access(&db, Some(secret), false).is_err());
    let key = format!("http:{secret}");
    assert_eq!(mcp_access(&db, Some(&key), false).unwrap(), "viewer");
    assert!(mcp_access(&db, Some(&key), true).is_err());
    let call = |name: &str| {
        crate::mcp::http_reply(
            folder, folder,
            secret,
            json!({"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":name}}),
        )
    };
    assert_eq!(
        call("probem_overview").unwrap().unwrap()["result"]["isError"],
        false
    );
    assert_eq!(
        call("probem_add_requirement").unwrap().unwrap()["result"]["isError"],
        true
    );
    run("remove_account", admin, guest).unwrap();
    assert!(call("probem_overview").is_err());
    assert!(mcp_access(&db, Some(&key), false).is_err());
    assert!(run("read", reader, json!({})).is_err());
    let pm = json!({"username":"pm","password":"pm-password","role":"pm"});
    run("add_account", admin, pm).unwrap();
    let pm = run(
        "login",
        "",
        json!({"username":"pm","password":"pm-password"}),
    )
    .unwrap();
    assert_eq!(pm["role"], "pm");
    let pm_token = pm["token"].as_str().unwrap();
    assert!(run("mcp_issue", pm_token, json!({"write":true})).is_err());
    let pm_grant = run("mcp_issue", pm_token, json!({"write":false})).unwrap();
    assert!(pm_grant["expiresAt"].as_i64().unwrap() > 0);
    let pm_secret = pm_grant["token"].as_str().unwrap();
    let pm_key = format!("http:{pm_secret}");
    assert_eq!(mcp_access(&db, Some(&pm_key), false).unwrap(), "pm");
    assert!(mcp_access(&db, Some(&pm_key), true).is_err());
    let reply = crate::mcp::http_reply(
        folder, folder,
        pm_secret,
        json!({"jsonrpc":"2.0","id":1,"method":"tools/list"}),
    )
    .unwrap()
    .unwrap();
    assert!(reply["result"]["tools"]
        .as_array()
        .unwrap()
        .iter()
        .all(|tool| tool["annotations"]["readOnlyHint"] == true));
    let edit = json!({"title":"Checkout","attachments":[]});
    run("requirement", token, edit.clone()).unwrap();
    assert!(run("requirement", token, edit).is_err());
    assert_eq!(
        run("read", token, json!({})).unwrap()["state"]["requirements"][0]["title"],
        "Checkout"
    );
    let (mut desktop, id) = connect(folder, folder).unwrap();
    let version = run("version", token, json!({})).unwrap();
    perform(
        &mut desktop,
        folder,
        &id,
        "tester",
        "requirement",
        &json!({"version":version,"title":"Saved from desktop"}),
    )
    .unwrap();
    assert_ne!(run("version", token, json!({})).unwrap(), version);
    assert_eq!(
        run("read", admin, json!({})).unwrap()["state"]["requirements"][1]["title"],
        "Saved from desktop"
    );
    let op = "requirement_delete";
    assert!(run(op, admin, json!({"ids":[1],"version":version})).is_err());
    let remove = json!({"ids":[1],"version":run("version", admin, json!({})).unwrap()});
    assert!(run(op, token, remove.clone()).is_err());
    run(op, admin, remove).unwrap();
    let after = run("read", token, json!({})).unwrap();
    assert_eq!(after["state"]["requirements"].as_array().unwrap().len(), 1);
    assert_eq!(after["state"]["requirements"][0]["id"], 2);
    run("logout", token, json!({})).unwrap();
    assert!(run("read", token, json!({})).is_err());
}

#[test]
fn personal_host_requires_a_valid_invitation_on_the_web() {
    let tmp = tempfile::tempdir().unwrap();
    let folder = tmp.path();
    crate::projects::seed_test_projects(folder);
    let db = open(folder, "P1").unwrap();
    let path = data_dir(&db).unwrap().to_owned();
    drop(db);
    let dir = folder.join(".probem");
    std::fs::rename(path, &dir).unwrap();
    std::fs::write(dir.join("project.json"), r#"{"version":1,"id":"P1"}"#).unwrap();
    validate(folder).unwrap();
    let (mut db, _) = connect(folder, folder).unwrap();
    let link = guest_admin(&mut db, "invite_create", &json!({"role":"tester"})).unwrap();
    let run = |op, token: &str, data: Value| dispatch(folder, folder, op, token, &data);
    assert!(run("read", "", json!({})).is_err());
    let input = json!({"invite":link["urlToken"],"role":"lead"});
    let guest = run("join", "", input.clone()).unwrap();
    assert!(run("join", "", input).is_err());
    let token = guest["token"].as_str().unwrap();
    assert_eq!(guest["role"], "tester");
    for op in [
        "invite_create",
        "host_start",
        "add_account",
        "approve",
        "setup",
    ] {
        assert!(run(op, token, json!({})).is_err());
    }
    run(
        "requirement",
        token,
        json!({"title":"Through guest access"}),
    )
    .unwrap();
    assert!(run("mcp_issue", "", json!({"write":true})).is_err());
    let grant = run(
        "mcp_issue",
        token,
        json!({"write":true,"durationMinutes":600}),
    )
    .unwrap();
    let key = format!("http:{}", grant["token"].as_str().unwrap());
    assert!(key.starts_with("http:w_"));
    assert_eq!(mcp_access(&db, Some(&key), true).unwrap(), "tester");
    let expiry: i64 = db
        .query_row("SELECT expires FROM guest_members", [], |r| r.get(0))
        .unwrap();
    assert_eq!(grant["expiresAt"], expiry);
    guest_admin(&mut db, "invite_revoke", &json!({"id":link["inviteId"]})).unwrap();
    assert!(mcp_access(&db, Some(&key), false).is_err());
    assert!(run("read", token, json!({})).is_err());
    assert_eq!(configured(&db).unwrap(), false);
}
