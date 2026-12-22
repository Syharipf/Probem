mod auth;
#[cfg(any(feature = "host", test))]
pub(crate) mod host;
mod snapshots;
mod storage;
#[cfg(test)]
mod tests;

use crate::{domain::*, plugins};
pub(crate) use auth::{
    accounts, authorize, change_password, guest_admin, login, logout, mcp_access, mcp_grant,
};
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
    db.query_row("SELECT COUNT(*) FROM users", [], |r| r.get::<_, i64>(0))
        .map(|n| json!(n > 0))
        .map_err(sql)
}

// Apply the same restrictions before desktop side effects and direct workspace calls.
pub(crate) fn check_project_access(role: &str, op: &str) -> Result<()> {
    match role {
        "personal" | "tester" | "lead" => Ok(()),
        "developer" if op == "transition" => Ok(()),
        "developer" | "viewer"
            if matches!(
                op,
                "read"
                    | "version"
                    | "mcp_setup"
                    | "mcp_issue"
                    | "mcp_revoke"
                    | "change_password"
                    | "download_stage"
                    | "preview_attachment"
                    | "download_attachment"
                    | "export_requirements_file"
                    | "local_ci"
            ) =>
        {
            Ok(())
        }
        _ => Err("This action is unavailable for your project role".into()),
    }
}

fn check_role(role: &str, op: &str) -> Result<()> {
    let required = match op {
        "transition" if role == "developer" => "developer",
        "http_test" => "personal",
        "approve" | "ready" | "waive" | "sign" | "restore" => "lead",
        "plan"
        | "scope"
        | "catalog"
        | "planning"
        | "requirement"
        | "requirements_bulk"
        | "requirements_import"
        | "case"
        | "revise"
        | "manual"
        | "import"
        | "finding_files"
        | "defect"
        | "transition" => "tester",
        "snapshot" | "export" | "backup" | "invalidate" => role,
        _ => return Err("Invalid action".into()),
    };
    if role != "personal" && role != required && !(role == "lead" && required == "tester") {
        return Err(format!("Requires {required} login"));
    }
    Ok(())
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
        let hash = digest(&json!([project, format, input["raw"]]).to_string());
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
    #[cfg_attr(not(any(feature = "host", test)), allow(dead_code))]
    Host(&'a str, &'a str),
    Mcp(Option<&'a str>),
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

fn perform_inner(
    db: &mut Connection,
    root: &Path,
    project: &str,
    caller: Caller<'_>,
    op: &str,
    input: &Value,
) -> Result<Value> {
    let mcp = matches!(caller, Caller::Mcp(_));
    let directory = data_dir(db)?.to_owned();
    let portable = directory.file_name() == Some(".probem".as_ref());
    let identity = if portable {
        crate::portable::portable_id(&directory)?
    } else {
        project.to_owned()
    };
    if (mcp || matches!(caller, Caller::Host(..))) && (!portable || identity != project) {
        return Err("Project changed. Reconnect.".into());
    }
    let project = identity.as_str();
    let tx = db
        .transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)
        .map_err(sql)?;
    let access;
    let role = match caller {
        Caller::Desktop(role) => role,
        Caller::Host(session, token) => {
            access = authorize(&tx, session, token)?;
            access.as_str()
        }
        Caller::Mcp(token) => {
            access = mcp_access(&tx, token, true)?;
            access.as_str()
        }
    };
    check_project_access(role, op)?;
    let mut state = live(&tx)?;
    if mcp {
        if state["signoff"].as_str().is_some_and(|s| !s.is_empty())
            || (!matches!(op, "manual" | "transition") && state["approved"] == true)
        {
            return Err("This baseline is protected. Review changes in the desktop app.".into());
        }
        if op == "manual" && input.get("attachments").is_some() {
            return Err("Attach local evidence in the desktop app.".into());
        }
        let allowed = match role {
            "developer" | "lead" if op == "transition" => state["ready"] == true,
            "personal" | "tester" | "lead" => matches!(
                op,
                "requirement" | "planning" | "case" | "catalog" | "manual"
            ),
            _ => false,
        };
        if !allowed {
            return Err("This action is unavailable through MCP".into());
        }
    }
    if op == "read" {
        return overview(&tx, &state);
    }
    if op == "draft" {
        write(&tx, input["body"].as_str().ok_or("Missing draft")?)?;
        tx.commit().map_err(sql)?;
        return Ok(json!("Draft saved"));
    }
    check_role(role, op)?;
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
    let mut detail = String::new();
    if let Some(r) = &receipt {
        let raw = input["raw"].as_str().ok_or("Missing report")?;
        let items = plugins::parse(r.format, raw)?;
        if role == "personal" {
            personal_import(&mut state, r.format, items)?
        } else {
            import_from(&mut state, r.format, items)?
        }
        detail = format!("{} · {} · {}", r.format, r.key, r.hash);
    } else {
        match op {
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
            "revise" => {
                freeze(&tx, project, &state, "snapshot")?;
                revise(&mut state)?
            }
            _ if role == "personal" => {
                if state["approved"] == true
                    && (development(op, input)
                        || matches!(
                            op,
                            "requirement"
                                | "requirements_bulk"
                                | "requirements_import"
                                | "plan"
                                | "scope"
                                | "planning"
                                | "case"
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
    if matches!(op, "planning" | "catalog") {
        detail = field(input, "section")?.to_owned();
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
    let job = log(&tx, role, op, &detail)?;
    if let Some(r) = receipt {
        r.persist(&tx, job)?
    }
    if !matches!(op, "export" | "snapshot" | "backup") {
        save_state(&tx, &mut state, job)?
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
                .expect("saved requirement")
                .len() as u64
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
