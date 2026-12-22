//! Team-only access to an existing portable workspace. Browser sessions never
//! authorize desktop commands, even when both run in the same process.
use super::*;
use crate::portable;
use rusqlite::OpenFlags;

fn catalog(section: &str) -> bool {
    matches!(
        section,
        "caseDetails"
            | "scenarios"
            | "suites"
            | "lessons"
            | "devices"
            | "tools"
            | "dependencies"
            | "configuration"
    )
}

fn shared(mut state: Value) -> Value {
    if let Some(entries) = state["catalog"].as_object_mut() {
        entries.retain(|key, _| catalog(key));
    }
    for key in ["attempts", "defects", "requirements"] {
        if let Some(rows) = state[key].as_array_mut() {
            for row in rows {
                row["attachments"] = json!([]);
                if key == "requirements" {
                    row["history"] = json!([]);
                }
                if key == "attempts" && row["source"] != "manual" {
                    row["evidence"] = json!("");
                }
            }
        }
    }
    json!({"state":state,"history":[],"snapshots":[],"draft":"","quality":QUALITY})
}

fn connect(folder: &Path) -> Result<(Connection, String)> {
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
    db.execute_batch("PRAGMA trusted_schema=OFF; PRAGMA busy_timeout=3000;")
        .map_err(sql)?;
    Ok((db, project))
}

pub fn validate(folder: &Path) -> Result<()> {
    connect(folder).map(|_| ())
}

pub fn dispatch(folder: &Path, op: &str, token: &str, data: &Value) -> Result<Value> {
    let (mut db, project) = connect(folder)?;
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
    match op {
        "mcp_issue" | "mcp_revoke" => auth::grant(&mut db, &session, token, op, data, true),
        "accounts" | "add_account" | "remove_account" => {
            let role = authorize(&db, &session, token)?;
            accounts(&mut db, &role, op, data)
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
        "plan" | "scope" | "planning" | "catalog" | "requirement" | "requirements_bulk"
        | "case" | "manual" | "defect" | "transition" | "approve" | "ready" => {
            if !data.is_object() || (op == "catalog" && !catalog(field(data, "section")?)) {
                return Err("Unsupported workspace change".into());
            }
            let mut input = data.clone();
            if let Some(files) = input.as_object_mut().unwrap().remove("attachments") {
                if files != json!([]) {
                    return Err("Manage local files in the desktop app".into());
                }
            }
            perform_inner(
                &mut db,
                folder,
                &project,
                Caller::Host(&session, token),
                op,
                &input,
            )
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
    let run = |op, token: &str, data: Value| dispatch(folder, op, token, &data);
    assert!(run("read", "", json!({})).is_err());
    let user = run(
        "login",
        "",
        json!({"username":"tester","password":"tester-pass"}),
    )
    .unwrap();
    let token = user["token"].as_str().unwrap();
    assert_eq!(run("version", token, json!({})).unwrap(), 0);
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
        folder,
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
    let (db, _) = connect(folder).unwrap();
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
            folder,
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
    let edit = json!({"title":"Checkout","attachments":[]});
    run("requirement", token, edit.clone()).unwrap();
    assert!(run("requirement", token, edit).is_err());
    assert_eq!(
        run("read", token, json!({})).unwrap()["state"]["requirements"][0]["title"],
        "Checkout"
    );
    let (mut desktop, id) = connect(folder).unwrap();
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
    let (mut db, _) = connect(folder).unwrap();
    let link = guest_admin(&mut db, "invite_create", &json!({"role":"tester"})).unwrap();
    let run = |op, token: &str, data: Value| dispatch(folder, op, token, &data);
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
    let grant = run("mcp_issue", token, json!({"write":true})).unwrap();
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
