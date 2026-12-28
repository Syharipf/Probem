mod auth;
pub(crate) mod import_review;
#[cfg(any(feature = "host", test))]
pub(crate) mod host;
mod snapshots;
mod storage;
#[cfg(test)]
mod tests;

use crate::{domain::*, plugins};
pub(crate) use auth::{
    switch_role, clear_saved_login, forget_login, remember_login, restore_login,
    access, accounts, audit_action, audit_denial, audit_entries, authorize, change_password, guest_admin, login, logout, recovery_role, require_member_admin, resume,
    ci_access, identity_command, mcp_access, mcp_session_access, mcp_grant,
};
use crate::rbac::{self, Channel};
use rusqlite::{params, Connection, OptionalExtension};
use serde_json::{json, Value};
use snapshots::{export, freeze, restore};
use std::path::Path;
pub(crate) use storage::{data_dir, live, log, open};
use storage::{overview, save_state, sql, write};
#[cfg(test)]
use {
    snapshots::frozen,
    storage::{list, read},
};

pub(crate) fn workspace_version(db: &Connection) -> Result<Value> {
    db.query_row(
        "SELECT coalesce((SELECT json_extract(body, '$.version') FROM live WHERE id=1),0)",
        [],
        |r| r.get::<_, i64>(0),
    )
    .map(|v| json!(v))
    .map_err(sql)
}

pub(crate) fn configured(db: &Connection) -> Result<Value> {
    auth::configured(db).map(|value| json!(value))
}

// Apply the same authorization matrix before desktop side effects and direct
// workspace calls. Unknown operations are denied.
pub(crate) fn check_project_access(role: &str, op: &str) -> Result<()> {
    check_project_access_channel(role, op, Channel::Desktop)
}

pub(crate) fn check_project_access_channel(role: &str, op: &str, channel: Channel) -> Result<()> {
    rbac::require(role, op, channel)
}

struct Receipt<'a> {
    key: &'a str,
    format: &'a str,
    hash: String,
}
impl<'a> Receipt<'a> {
    fn new(project: &str, input: &'a Value) -> Result<Self> {
        let key = field(input, "receipt")?;
        let format = field(input, "format")?;
        let data = if input["retainReport"] == true {
            json!([project, format, input["raw"], input["reportBuild"], input["mapping"], input["skipUnmapped"],
                input["runId"], input["environmentId"], input["deviceId"]])
        } else {
            json!([project, format, input["raw"]])
        };
        let hash = digest(&data.to_string());
        Ok(Self { key, format, hash })
    }
    fn replay(&self, db: &Connection) -> Result<Option<i64>> {
        let previous = db
            .query_row(
                "SELECT digest,job FROM receipts WHERE key=?",
                [self.key],
                |row| Ok((row.get::<_, String>(0)?, row.get::<_, i64>(1)?)),
            )
            .optional()
            .map_err(sql)?;
        match previous {
            Some((hash, id)) if hash == self.hash => Ok(Some(id)),
            Some(_) => Err("409 · Receipt already used for different content".into()),
            None => Ok(None),
        }
    }
    fn persist(&self, db: &Connection, job: i64) -> Result<()> {
        db.execute(
            "INSERT INTO receipts VALUES(?,?,?)",
            params![self.key, self.hash, job],
        )
        .map_err(sql)?;
        Ok(())
    }
}

pub(crate) fn perform(
    db: &mut Connection,
    root: &Path,
    project: &str,
    role: &str,
    op: &str,
    input: &Value,
) -> Result<Value> {
    perform_inner(db, root, project, Caller::Desktop(role), op, input)
}

enum Caller<'a> {
    Desktop(&'a str),
    DesktopAccount(&'a str, &'a str),
    #[cfg_attr(not(any(feature = "host", test)), allow(dead_code))]
    Host(&'a str, &'a str),
    Mcp(Option<&'a str>),
    Ci(&'a str),
}

pub(crate) fn perform_assurance(
    db: &mut Connection,
    root: &Path,
    project: &str,
    token: &str,
    input: &Value,
) -> Result<Value> {
    perform_inner(db, root, project, Caller::DesktopAccount(project, token), "assurance", input)
}

pub(crate) fn perform_account(
    db: &mut Connection,
    root: &Path,
    project: &str,
    token: &str,
    op: &str,
    input: &Value,
) -> Result<Value> {
    perform_inner(db, root, project, Caller::DesktopAccount(project, token), op, input)
}

pub(crate) fn perform_mcp(
    db: &mut Connection,
    project: &str,
    op: &str,
    input: &Value,
    token: Option<&str>,
) -> Result<Value> {
    perform_inner(db, Path::new(""), project, Caller::Mcp(token), op, input)
}

pub(crate) fn import_ci(db: &mut Connection, project: &str, input: &Value, token: &str) -> Result<Value> {
    perform_inner(db, Path::new(""), project, Caller::Ci(token), "import", input)
}

fn perform_inner(
    db: &mut Connection,
    root: &Path,
    project: &str,
    caller: Caller<'_>,
    op: &str,
    input: &Value,
) -> Result<Value> {
    let mcp = matches!(caller, Caller::Mcp(_));
    let ci = matches!(caller, Caller::Ci(_));
    let directory = data_dir(db)?.to_owned();
    let portable = directory.file_name() == Some(".probem".as_ref());
    let identity = if portable {
        crate::portable::portable_id(&directory)?
    } else {
        project.to_owned()
    };
    if (mcp || ci || matches!(caller, Caller::Host(..))) && (!portable || identity != project) {
        return Err("Project changed. Reconnect.".into());
    }
    let project = identity.as_str();
    let tx = db
        .transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)
        .map_err(sql)?;
    let access;
    let role = match caller {
        Caller::Desktop(role) => role,
        Caller::Host(session, token) | Caller::DesktopAccount(session, token) => {
            access = authorize(&tx, session, token)?;
            access.as_str()
        }
        Caller::Mcp(token) => {
            access = mcp_access(&tx, token, true)?;
            access.as_str()
        }
        Caller::Ci(token) => {
            access = ci_access(&tx, token)?;
            access.as_str()
        }
    };
    let channel = match caller {
        Caller::Desktop(_) | Caller::DesktopAccount(..) => Channel::Desktop,
        Caller::Host(..) => Channel::Host,
        Caller::Mcp(_) => Channel::Mcp,
        Caller::Ci(_) => Channel::Ci,
    };
    check_project_access_channel(role, op, channel)?;
    let mut state = live(&tx)?;
    let signed = state["signoff"].as_str().is_some_and(|value| !value.is_empty());
    let approved = state["approved"] == true;
    rbac::require_state(role, op, channel, signed, approved)?;
    if ci && signed {
        return Err("The release is signed. Start another revision before importing CI results.".into());
    }
    if mcp {
        if signed || (!matches!(op, "manual" | "transition") && approved) {
            return Err("This baseline is protected. Review changes in the desktop app.".into());
        }
        if op == "manual" && input.get("attachments").is_some() {
            return Err("Attach local evidence in the desktop app.".into());
        }
        if matches!(role, "developer" | "lead" | "owner") && op == "transition" && state["ready"] != true {
            return Err("This action is unavailable through MCP".into());
        }
    }
    let session_account = || match caller {
        Caller::DesktopAccount(session, token) | Caller::Host(session, token) => {
            auth::session_account_id(&tx, session, token, role)
        }
        Caller::Desktop(_) | Caller::Mcp(_) | Caller::Ci(_) => Ok(None),
    };
    if matches!(op, "assignable_members" | "notifications" | "notification_dismiss") {
        let account_id = session_account()?;
        return match op {
            "assignable_members" => Ok(match account_id {
                Some(_) => crate::accounts::assignable_members(&tx, project)?,
                None => json!([]),
            }),
            "notifications" => Ok(match account_id {
                Some(account_id) => crate::accounts::inbox(&tx, project, &account_id)?,
                None => json!([]),
            }),
            "notification_dismiss" => {
                let account_id = account_id.ok_or("Sign in to this project")?;
                let id = input["id"].as_i64().filter(|id| *id > 0)
                    .ok_or("Select a notification")?;
                crate::accounts::dismiss_notification(&tx, project, &account_id, id, &now())?;
                tx.commit().map_err(sql)?;
                Ok(json!(true))
            }
            _ => unreachable!(),
        };
    }
    if op == "read" {
        return overview(&tx, &state);
    }
    if op == "coverage_trend" {
        return snapshots::coverage_trend(&tx, project, &state["revision"]);
    }
    if op == "trace_previous" {
        return snapshots::previous_trace(&tx, project, &state["revision"]);
    }
    if op == "closure_inspect" {
        return snapshots::closure_inspect(&tx, project, &state, input);
    }
    if op == "draft" {
        write(&tx, input["body"].as_str().ok_or("Missing draft")?)?;
        tx.commit().map_err(sql)?;
        return Ok(json!("Draft saved"));
    }
    let receipt = (op == "import")
        .then(|| Receipt::new(project, input))
        .transpose()?;
    if let Some(r) = &receipt {
        if let Some(id) = r.replay(&tx)? {
            return Ok(json!(format!("Replayed J{id} · no changes")));
        }
    }
    if input["version"] != state["version"] {
        return Err("Workspace changed. Reload before submitting.".into());
    }
    let previous_assignee = if op == "defect_update" {
        state["defects"].as_array().and_then(|rows| rows.iter().find(|row| row["id"] == input["id"]))
            .and_then(|row| row["assigneeId"].as_str()).map(str::to_owned)
    } else {
        None
    };
    if op == "planning" && input["section"] == "criteria" && role == "tester" {
        let old = state["planning"]["criteria"].as_array().map(Vec::as_slice).unwrap_or(&[]);
        if input["rows"].as_array().is_some_and(|rows| rows.iter().any(|row|
            row["status"] == "Waived" && !old.iter().any(|before|
                before["id"] == row["id"] && ["status","waiverBy","waiverReason","waiverUntil","evidence"]
                .iter().all(|key| before[*key].as_str().unwrap_or("") == row[*key].as_str().unwrap_or(""))))) {
            return Err("QA Lead must approve planning waivers".into());
        }
    }
    if role == "tester" && matches!(op,"case"|"case_update"|"case_batch") {
        let rows = if op=="case_batch" { input["rows"].as_array().map(Vec::as_slice).unwrap_or(&[]) } else { std::slice::from_ref(input) };
        let cases = state["cases"].as_array().map(Vec::as_slice).unwrap_or(&[]);
        if rows.iter().any(|row|row["review"]=="Ready" && !cases.iter().any(|old| !row["id"].is_null() &&
            row["id"]==old["id"] && (old["review"].is_null() || old["review"]=="Ready"))) {
            return Err("QA Lead must approve a test case".into());
        }
    }
    let mut owned_input;
    let input = if matches!(op,"ready"|"invalidate"|"readiness_override"|"environment_event"|"evidence_correct"|"risk_accept"|"risk_endorse"|"closure_settings"|"closure_approval"|"sign"|"assurance") {
        owned_input = input.clone();
        if matches!(op, "assurance" | "risk_accept" | "risk_endorse" | "closure_settings" | "closure_approval" | "sign") {
            let actor = match caller {
                Caller::Host(session, token) | Caller::DesktopAccount(session, token) => {
                    auth::session_actor(&tx, session, token, role)?
                }
                _ if role == "personal" => "Personal".into(),
                _ => role.into(),
            };
            // Never trust a client-supplied identity for an audit decision.
            owned_input["actor"] = json!(actor);
            let decision_role = if role == "owner" {
                if op == "risk_endorse" || (op == "assurance" && input["action"] == "endorse") { "pm" } else { "lead" }
            } else { role };
            owned_input["actorRole"] = json!(decision_role);
            if let Some(row) = owned_input.as_object_mut() {
                row.remove("by");
                row.remove("name");
            }
        } else {
            owned_input["actor"] = json!(role);
        }
        &owned_input
    } else { input };
    let mut detail = String::new();
    if let Some(r) = &receipt {
        if input.get("reportBuild").is_some() && field(input, "reportBuild")? != state["build"] {
            return Err("Report build does not match the current target build".into());
        }
        let raw = input["raw"].as_str().ok_or("Missing report")?;
        if raw.len()>4*1024*1024 { return Err("Report exceeds 4 MiB".into()); }
        if input["retainReport"] == true {
            if let Some(job)=import_review::duplicate(&tx,&state,r.format,raw)? {
                return Err(format!("An identical report already exists for this build · J{job}"));
            }
        }
        let mut items = plugins::parse(r.format, raw)?;
        import_review::mappings(&mut items,input,&state)?;
        let before=state["attempts"].as_array().map_or(0, Vec::len);
        import_results(&mut state, r.format, items, input, role == "personal")?;
        if let Some(attempts)=state["attempts"].as_array_mut() {
            for attempt in attempts.iter_mut().skip(before) {
                attempt["importReceipt"] = json!(r.key);
            }
        }
        detail = format!("{} · {} · {}", r.format, r.key, r.hash);
    } else {
        match op {
            "requirement" if input.get("comment").is_some() => {
                if state["approved"] == true && role != "personal" {
                    return Err("Approved baseline is immutable. Start a revision.".into());
                }
                let text = field(input, "comment")?;
                let item = state["requirements"]
                    .as_array_mut()
                    .and_then(|rows| rows.iter_mut().find(|row| row["id"] == input["id"]))
                    .ok_or("Unknown requirement")?;
                if item["archived"] == true {
                    return Err("Restore the requirement before commenting".into());
                }
                if item["comments"].is_null() {
                    item["comments"] = json!([]);
                }
                let comments = item["comments"].as_array_mut().ok_or("Invalid comments")?;
                if comments.len() >= 200 {
                    return Err("Maximum 200 comments per requirement".into());
                }
                comments.push(json!({"text":text,"actor":role,"at":now()}));
                detail = format!("Comment on requirement {}", input["id"]);
            }
            "risk_accept" => {
                if role == "personal" { personal_apply(&mut state, op, input)?; }
                else { apply(&mut state, op, input)?; }
                detail = format!("{} · R-{} · {}", input["id"], input["riskId"], field(input, "actor")?);
            }
            "snapshot" | "backup" => freeze(&tx, project, &state, op)?,
            "restore" => restore(&tx, project, input, &mut state)?,
            "export" => {
                let reports = if portable {
                    directory.join("reports")
                } else {
                    root.join(project).join("exports")
                };
                detail = export(&tx, &reports, project, input)?;
            }
            "sign" => {
                freeze(&tx, project, &state, "backup")?;
                if role == "personal" { personal_apply(&mut state,op,input)?; }
                else { apply(&mut state,op,input)?; }
            }
            "revise" => {
                freeze(&tx, project, &state, "snapshot")?;
                revise(&mut state)?
            }
            _ if role == "personal" => {
                if state["approved"] == true
                    && !(op == "planning" && is_planning_review(&state,input))
                    && (development(op, input)
                        || matches!(
                            op,
                            "requirement"
                                | "requirements_bulk"
                                | "requirements_import"
                                | "plan"
                                | "scope"
                                | "planning"
                                | "planning_template"
                                | "case"
                                | "case_update"
                                | "case_batch"
                        ))
                {
                    freeze(&tx, project, &state, "snapshot")?;
                    state["approved"] = json!(false);
                    state["approvedAt"] = Value::Null;
                    state["ready"] = json!(false);
                }
                personal_apply(&mut state, op, input)?
            }
            _ => apply(&mut state, op, input)?,
        }
    }
    if op == "requirement_delete" {
        detail = input["ids"].to_string();
    } else if matches!(op, "planning" | "catalog") {
        detail = field(input, "section")?.to_owned();
    } else if op == "assurance" {
        detail = field(input, "action")?.to_owned();
    } else if op == "manual" {
        detail = input["category"]
            .as_str()
            .unwrap_or("Manual Testing")
            .to_owned();
    }
    if mcp {
        detail = if detail.is_empty() {
            "MCP".into()
        } else {
            format!("MCP · {detail}")
        };
    }
    if ci {
        detail = if detail.is_empty() { "CI".into() } else { format!("CI · {detail}") };
    }
    let job = log(&tx, role, op, &detail)?;
    if let Some(r) = receipt {
        if input["retainReport"]==true {
            if let Some(attempts)=state["attempts"].as_array_mut() {
                for attempt in attempts.iter_mut().rev().take_while(|a|a["importReceipt"] == r.key) {
                    attempt["reportJob"]=json!(job);
                }
            }
        }
        r.persist(&tx, job)?;
        if input["retainReport"]==true {
            import_review::retain(&tx, job, &state, r.format, input["raw"].as_str().ok_or("Missing report")?)?;
        }
    }
    if !matches!(op, "export" | "snapshot" | "backup") {
        save_state(&tx, &mut state, job)?
    }
    if matches!(op, "defect" | "defect_update") {
        let defect = state["defects"].as_array().and_then(|rows| {
            if op == "defect" {
                rows.last()
            } else {
                rows.iter().find(|row| row["id"] == input["id"])
            }
        });
        if let Some(defect) = defect {
            if let Some(account_id) = defect["assigneeId"].as_str()
                .filter(|id| previous_assignee.as_deref() != Some(*id))
            {
                session_account()?.ok_or("Sign in to assign a defect")?;
                let account = crate::accounts::account_by_id(&tx, account_id)?
                    .ok_or("Choose an active member of this project")?;
                if crate::accounts::membership(&tx, &account, project)?.is_none() {
                    return Err("Choose an active member of this project".into());
                }
                let defect_id = defect["id"].as_u64().ok_or("Invalid defect ID")? as usize;
                let title = defect["title"].as_str().ok_or("Invalid defect title")?;
                crate::accounts::notify_assignment(
                    &tx,
                    project,
                    account_id,
                    defect_id,
                    job,
                    title,
                    &now(),
                )?;
            }
        }
    }
    if matches!(op, "risk_accept" | "risk_endorse" | "sign" | "restore" | "closure_approval") {
        if let Caller::Host(_, token) | Caller::DesktopAccount(_, token) = caller {
            audit_action(&tx, token, op, channel, true, "")?;
        }
    }
    tx.commit().map_err(sql)?;
    if portable && op == "backup" {
        return Ok(json!(match crate::portable::backup(&directory, project) {
            Ok(path) => format!("Backup saved · {}", path.display()),
            Err(error) => format!("Database backup saved. Folder copy failed. {error}"),
        }));
    }
    if op == "requirement" {
        let id = input["id"].as_u64().unwrap_or_else(|| {
            state["requirements"]
                .as_array()
                .and_then(|rows| rows.last())
                .and_then(|row| row["id"].as_u64())
                .expect("saved requirement ID")
        });
        return Ok(json!({"id":id,"version":job}));
    }
    if mcp {
        return Ok(json!({"version":job}));
    }
    Ok(json!(if op == "export" {
        detail
    } else {
        format!("Saved · J{job}")
    }))
}
