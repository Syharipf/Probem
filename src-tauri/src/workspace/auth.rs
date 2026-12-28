mod guests;
mod identity;
mod remembered;
pub(crate) use identity::identity_command;
pub(crate) use remembered::{clear_saved_login, forget_login, remember_login, restore_login};
use crate::accounts::{self, Account};
use crate::domain::*;
pub(crate) use guests::{guest_access, guest_admin};
use rusqlite::{params, Connection, OptionalExtension};
use serde_json::{json, Value};

use super::storage::{log, project_identity, sql};
use argon2::{password_hash::SaltString, Argon2, PasswordHash, PasswordVerifier};
use rand_core::OsRng;
use std::{
    collections::HashMap,
    sync::{LazyLock, Mutex},
};

#[derive(Clone)]
struct Session {
    guest: bool,
    web: bool,
    expires: i64,
    project: String,
    /// `g:<account id>` for installation accounts, `guest:<id>` for invites.
    account: String,
    username: String,
    version: i64,
    selected_role: Option<String>,
    hash: String,
}
type Sessions = HashMap<String, Session>;
static SESSIONS: LazyLock<Mutex<Sessions>> = LazyLock::new(Default::default);

fn sessions() -> Result<std::sync::MutexGuard<'static, Sessions>> {
    SESSIONS.lock().map_err(|_| "Session unavailable".into())
}

fn drop_sessions(account: &str) {
    if let Ok(mut sessions) = SESSIONS.lock() {
        sessions.retain(|_, session| session.account != account);
    }
}

fn team(db: &Connection, project: &str) -> Result<bool> {
    Ok(accounts::owner_exists(db)? || accounts::project_team(db, project)? || legacy_users(db)? > 0)
}

pub(crate) fn configured(db: &Connection) -> Result<bool> {
    team(db, &project_identity(db)?)
}

fn legacy_users(db: &Connection) -> Result<i64> {
    db.query_row("SELECT COUNT(*) FROM users", [], |r| r.get(0))
        .map_err(sql)
}

fn legacy_hash(db: &Connection, name: &str) -> Result<Option<(String, String)>> {
    db.query_row(
        "SELECT role,hash FROM users
         WHERE (instr(role,':')>0 AND substr(role,instr(role,':')+1)=? COLLATE NOCASE)
            OR role=? COLLATE NOCASE
         ORDER BY instr(role,':')>0 DESC LIMIT 1",
        params![name, name],
        |r| Ok((r.get(0)?, r.get(1)?)),
    )
    .optional()
    .map_err(sql)
}

fn legacy_role(key: &str) -> &str {
    key.split_once(':').map_or(key, |(role, _)| role)
}

fn authority_project(db: &Connection, requested: &str) -> Result<String> {
    let identity = project_identity(db)?;
    if !requested.starts_with("host:") && requested != identity
        && super::storage::data_dir(db)?.file_name() != Some(".probem".as_ref()) {
        return Err("Project changed. Reconnect.".into());
    }
    Ok(identity)
}

pub(crate) fn authorize(db: &Connection, project: &str, token: &str) -> Result<String> {
    if token.is_empty() {
        if !project.starts_with("host:") && !team(db, &authority_project(db, project)?)? {
            return Ok("personal".into());
        }
        return Err("Sign in to this project".into());
    }
    let session = sessions()?.get(token).cloned();
    let Some(session) = session else {
        return Err("Sign in to this project".into());
    };
    if session.expires <= chrono::Utc::now().timestamp() {
        logout(token)?;
        return Err("Session expired. Sign in again.".into());
    }
    if session.guest {
        return guests::authorize_guest(db, project, &session);
    }
    if session.web != project.starts_with("host:") {
        return Err("Sign in on this channel".into());
    }
    let Some(account) = accounts::account_by_id(db, session.account.trim_start_matches("g:"))?
    else {
        log(db, &session.username, "denied", "Account disabled")?;
        return Err("Session ended. Sign in again.".into());
    };
    if account.version != session.version {
        drop_sessions(&session.account);
        log(db, &account.username, "denied", "Session revoked")?;
        return Err("Session ended. Sign in again.".into());
    }
    match accounts::membership(db, &account, &authority_project(db, project)?)? {
        Some(membership) => Ok(if membership.role == "owner" {
            session.selected_role.unwrap_or(membership.role)
        } else {
            membership.role
        }),
        None => {
            log(db, &account.username, "denied", "Not a member of this project")?;
            Err("This account is not a member of this project".into())
        }
    }
}

pub(crate) fn recovery_role(db: &Connection, project: &str, token: &str) -> Result<String> {
    let active = sessions()?;
    let session = active.get(token).filter(|session| !session.web && !session.guest
        && session.expires > chrono::Utc::now().timestamp()).ok_or("Sign in again")?;
    let account = accounts::account_by_id(db, session.account.trim_start_matches("g:"))?
        .filter(|account| account.version == session.version).ok_or("Sign in again")?;
    accounts::membership(db, &account, project)?
        .filter(|membership| !membership.temporary)
        .map(|membership| if membership.role == "owner" { session.selected_role.clone().unwrap_or(membership.role) } else { membership.role }).ok_or_else(|| "No permanent project membership".into())
}

pub(crate) fn require_member_admin(db: &Connection, project: &str, token: &str) -> Result<()> {
    let role = authorize(db, project, token)?;
    if role == "personal" || role == "owner" { return Ok(()); }
    let active = sessions()?;
    let session = active.get(token).filter(|s| !s.guest).ok_or("A permanent QA Lead is required")?;
    let account = accounts::account_by_id(db, session.account.trim_start_matches("g:"))?
        .ok_or("A permanent QA Lead is required")?;
    if account.role != "lead" { return Err("A permanent QA Lead is required".into()); }
    Ok(())
}

pub(super) fn session_actor(db: &Connection, project: &str, token: &str, role: &str) -> Result<String> {
    authorize(db, project, token)?;
    if role == "personal" && token.is_empty() { return Ok("Personal".into()); }
    let active = sessions()?;
    let session = active.get(token).ok_or("Sign in to this project")?;
    if session.guest { return Ok(format!("guest:{}", session.account)); }
    Ok(session.account.clone())
}

pub(super) fn session_account_id(
    db: &Connection,
    project: &str,
    token: &str,
    role: &str,
) -> Result<Option<String>> {
    let actor = session_actor(db, project, token, role)?;
    Ok(actor.strip_prefix("g:").map(str::to_owned))
}

pub(crate) fn audit_denial(db: &Connection, token: &str, action: &str, channel: crate::rbac::Channel, reason: &str) {
    // Exclude free-form input and command errors from the audit record.
    let message = if reason.starts_with("Session") || reason.starts_with("Sign in") {
        "Invalid, expired or revoked session"
    } else if reason.contains("member") {
        "Project membership required"
    } else {
        "Role, channel or workflow did not allow the action"
    };
    let _ = audit_action(db, token, action, channel, false, message);
}

pub(crate) fn audit_action(db: &Connection, token: &str, action: &str, channel: crate::rbac::Channel, allowed: bool, reason: &str) -> Result<()> {
    let session = sessions()?.get(token).cloned()
        .filter(|session| session.web == (channel == crate::rbac::Channel::Host));
    let project = project_identity(db).ok();
    accounts::audit(db, project.as_deref(), session.as_ref().map(|s| s.account.as_str()),
        session.as_ref().map(|s| s.username.as_str()), action, channel.as_str(), allowed, reason, "")
}

pub(crate) fn audit_entries(db: &Connection) -> Result<Value> {
    let mut stmt = db.prepare(
        "SELECT at,account,action,channel,result,reason FROM acct.audit WHERE project=? ORDER BY id DESC LIMIT 200"
    ).map_err(sql)?;
    let items = stmt.query_map([project_identity(db)?], |row| Ok(json!({
        "at":row.get::<_,i64>(0)?, "account":row.get::<_,Option<String>>(1)?,
        "action":row.get::<_,String>(2)?, "channel":row.get::<_,String>(3)?,
        "result":row.get::<_,String>(4)?, "reason":row.get::<_,Option<String>>(5)?
    }))).map_err(sql)?.collect::<rusqlite::Result<Vec<_>>>().map_err(sql)?;
    Ok(json!(items))
}


pub(crate) fn accounts(db: &mut Connection, role: &str, op: &str, input: &Value) -> Result<Value> {
    if !matches!(role, "lead" | "owner") {
        return Err("Only the QA Lead can manage access".into());
    }
    let project = project_identity(db)?;
    let target = || -> Result<String> {
        crate::domain::field(input, "username")
            .map(|name| name.to_ascii_lowercase())
            .map_err(|_| "Enter a username".into())
    };
    match op {
        "accounts" => {}
        "access" => return access(db, "", crate::rbac::Channel::Desktop),
        "add_account" => {
            accounts::add_account(
                db,
                &project,
                &crate::domain::field(input, "username")?,
                crate::domain::field(input, "password")?,
                &crate::domain::field(input, "role")?,
            )?;
        }
        "add_member" => {
            let name = target()?;
            let expected = input["role"].as_str();
            accounts::add_membership(db, &project, &name, expected)?;
        }
        "set_role" => {
            if role != "owner" { return Err("Changing a role across projects requires the installation owner".into()); }
            let name = target()?;
            let account = accounts::find_account(db, &name)?.ok_or("Unknown account")?;
            accounts::set_role(
                db,
                &project,
                &account.id,
                &crate::domain::field(input, "role")?,
            )?;
        }
        "remove_account" | "remove_member" => {
            let name = target()?;
            let account = accounts::find_account(db, &name)?.ok_or("Unknown account")?;
            accounts::remove_member(db, &project, &account.id)?;
        }
        "delegate_lead" => {
            let name = target()?;
            let account = accounts::find_account(db, &name)?.ok_or("Unknown account")?;
            let minutes = input["minutes"]
                .as_i64()
                .ok_or("Choose a delegation period")?;
            accounts::delegate_lead(db, &project, &account.id, minutes)?;
        }
        "clear_delegation" => {
            let name = target()?;
            let account = accounts::find_account(db, &name)?.ok_or("Unknown account")?;
            accounts::clear_delegation(db, &project, &account.id)?;
        }
        _ => return Err("Unknown access operation".into()),
    }
    log(db, role, op, "")?;
    accounts::list_members(db, &project)
}

const LABELS: [(&str, &str); 40] = [
    ("read", "View project data"),
    ("version", "Check workspace version"),
    ("requirement", "Edit requirements"),
    ("requirements_bulk", "Bulk edit requirements"),
    ("requirements_import", "Import requirements"),
    ("case", "Edit test cases"),
    ("case_batch", "Bulk edit test cases"),
    ("manual", "Record manual results"),
    ("transition", "Move a defect"),
    ("approve", "Approve a baseline"),
    ("ready", "Confirm readiness"),
    ("sign", "Sign a release"),
    ("restore", "Restore a snapshot"),
    ("backup", "Back up the workspace"),
    ("risk_accept", "Accept a risk"),
    ("assurance", "Review assurance evidence"),
    ("assurance_approve", "Approve assurance"),
    ("mcp_issue", "Issue an MCP token"),
    ("mcp_revoke", "Revoke an MCP token"),
    ("run", "Start a test run"),
    ("cancel", "Cancel a test run"),
    ("run_create", "Plan a test run"),
    ("repositories", "Link repositories"),
    ("host_start", "Start the host"),
    ("invite_create", "Create an invitation"),
    ("add_account", "Create accounts"),
    ("add_member", "Add project members"),
    ("set_role", "Change roles"),
    ("remove_member", "Remove members"),
    ("delegate_lead", "Delegate QA Lead"),
    ("owner_enroll", "Enroll the installation owner"),
    ("audit", "Read the audit trail"),
    ("export", "Export reports"),
    ("download_attachment", "Download attachments"),
    ("download_source_report", "Download source reports"),
    ("download_report_artifact", "Download report artifacts"),
    ("export_evidence_bundle", "Export evidence"),
    ("change_password", "Change your password"),
    ("access", "View your access"),
    ("logout", "Sign out"),
];

fn label(action: &str) -> &str {
    LABELS
        .iter()
        .find(|(key, _)| *key == action)
        .map(|(_, label)| *label)
        .unwrap_or(action)
}

/// Effective grants for the current session, resolved by the backend matrix.
/// The UI never derives capabilities from the role name itself.
pub(crate) fn access(db: &Connection, token: &str, channel: crate::rbac::Channel) -> Result<Value> {
    let project = project_identity(db)?;
    if token.is_empty() && !team(db, &project)? {
        return Ok(json!({
            "username": "Personal",
            "roles": ["personal"],
            "project": project,
            "channel": channel.as_str(),
            "delegatedUntil": null,
            "permissions": crate::rbac::capabilities(crate::rbac::PERSONAL, channel)
                .into_iter().map(|action| json!({"action":action,"label":label(action),"allowed":true}))
                .collect::<Vec<_>>()
        }));
    }
    let session = sessions()?.get(token).cloned();
    let authority = if channel == crate::rbac::Channel::Host {
        let directory = super::storage::data_dir(db)?.parent().ok_or("Invalid project folder")?;
        format!("host:{}:{project}", directory.display())
    } else { project.clone() };
    let role = authorize(db, &authority, token)?;
    let (username, delegated) = match &session {
        Some(session) if !session.guest => {
            let account = accounts::account_by_id(db, session.account.trim_start_matches("g:"))?
                .ok_or("Session ended. Sign in again.")?;
            let until = accounts::membership(db, &account, &project)?
                .and_then(|grant| grant.until);
            (account.username, until)
        }
        Some(session) => (session.username.clone(), None),
        None => ("Personal".into(), None),
    };
    let actor_role = if delegated.is_some() { "delegated_lead" } else { role.as_str() };
    let state = super::live(db)?;
    let signed = state["signoff"].as_str().is_some_and(|signoff| !signoff.is_empty());
    let approved = state["approved"] == true;
    let permissions = crate::rbac::actions().iter().copied()
        .map(|action| {
            let reason = if session.as_ref().is_some_and(|session| session.selected_role.is_some())
                && action == "ci_issue" {
                Some("Switch to Installation owner to issue an account token".into())
            } else {
                crate::rbac::require_state(actor_role, action, channel, signed, approved).err()
            };
            let allowed = reason.is_none();
            let mut row = json!({
                "action": action,
                "label": label(action),
                "allowed": allowed
            });
            if let Some(reason) = reason {
                row["reason"] = json!(reason);
            }
            row
        })
        .collect::<Vec<_>>();
    Ok(json!({
        "username": username,
        "roles": crate::rbac::role_set(&role),
        "project": project,
        "channel": channel.as_str(),
        "delegatedUntil": delegated,
        "permissions": permissions
    }))
}

pub(crate) fn login(
    db: &mut Connection,
    project: &str,
    input: &Value,
    setup: bool,
) -> Result<Value> {
    let identity = project_identity(db)?;
    if setup {
        let lead = crate::domain::field(input, "lead")?;
        let pass = crate::domain::field(input, "password")?;
        let role = crate::domain::field(input, "role")?;
        if !matches!(role, "lead" | "tester") {
            return Err("Choose tester or lead".into());
        }
        let account = accounts::seed_team(db, &identity, "lead", lead, pass)?;
        let account = if role == "lead" {
            account
        } else {
            accounts::find_account(db, "tester")?.ok_or("Tester account was not created")?
        };
        accounts::audit(
            db,
            Some(&identity),
            Some(&account.id),
            Some(&account.username),
            "setup",
            "desktop",
            true,
            "",
            "team",
        )?;
        return finish_session(db, project, account, &role);
    }
    let (name, email_only) = if let Some(identifier) = input["username"].as_str() {
        if identifier.contains('@') {
            let address = accounts::identity::email(identifier).map_err(|_| "Invalid login")?;
            let name = accounts::identity::username_for_email(db, &address)?
                .ok_or("Invalid login")?;
            (name, true)
        } else {
            (accounts::username(&json!({"username":identifier.trim()}))?, false)
        }
    } else {
        (crate::domain::field(input, "role")?.to_ascii_lowercase(), false)
    };
    let pass = crate::domain::field(input, "password")?;
    let migrated = match accounts::authenticate(db, &name, pass) {
        Ok(account) => account,
        Err(_) if email_only => return Err("Invalid login".into()),
        Err(_) => {
            let Some((key, hash)) = legacy_hash(db, &name)? else {
                log(db, "anonymous", "denied", "Invalid login")?;
                accounts::audit(db, Some(&identity), None, Some(&name), "login", "desktop", false, "Invalid login", "")?;
                return Err("Invalid login".into());
            };
            if Argon2::default()
                .verify_password(pass.as_bytes(), &PasswordHash::new(&hash).map_err(|_| "Invalid login")?)
                .is_err()
            {
                log(db, "anonymous", "denied", "Invalid login")?;
                accounts::audit(db, Some(&identity), None, Some(&name), "login", "desktop", false, "Invalid login", "")?;
                return Err("Invalid login".into());
            }
            let role = legacy_role(&key);
            if !crate::rbac::valid_role(role) {
                return Err("Invalid account".into());
            }
            let account = accounts::import_legacy(db, &identity, &name, &hash, role)?;
            db.execute(
                "DELETE FROM users WHERE role=? AND hash=?",
                params![key, hash],
            )
            .map_err(sql)?;
            accounts::audit(db, Some(&identity), Some(&account.id), Some(&name), "legacy_import", "desktop", true, "", role)?;
            account
        }
    };
    let membership = accounts::membership(db, &migrated, &identity)?
        .ok_or("This account is not a member of this project")?;
    if input["personal"] == true {
        if membership.temporary || membership.role != "lead" || accounts::owner_exists(db)? {
            return Err("Personal conversion requires a permanent QA Lead on a standalone project".into());
        }
        let tx = db.transaction_with_behavior(rusqlite::TransactionBehavior::Immediate).map_err(sql)?;
        tx.execute("UPDATE acct.accounts SET version=version+1 WHERE id IN (SELECT account_id FROM acct.memberships WHERE project=?)", [&identity]).map_err(sql)?;
        tx.execute("DELETE FROM acct.memberships WHERE project=?", [&identity]).map_err(sql)?;
        tx.execute("DELETE FROM acct.projects WHERE project=?", [&identity]).map_err(sql)?;
        tx.execute("DELETE FROM users", []).map_err(sql)?;
        tx.execute_batch("DROP TABLE IF EXISTS mcp_grants; DROP TABLE IF EXISTS guest_passkeys; DROP TABLE IF EXISTS guest_members; DROP TABLE IF EXISTS guest_invites;").map_err(sql)?;
        log(&tx, &migrated.username, "personal", "Removed team access")?;
        tx.commit().map_err(sql)?;
        return Ok(json!({"token":"","role":"personal"}));
    }
    accounts::audit(db, Some(&identity), Some(&migrated.id), Some(&migrated.username), "login", "desktop", true, "", &membership.role)?;
    finish_session(db, project, migrated, &membership.role)
}

fn finish_session(
    db: &Connection,
    project: &str,
    account: Account,
    role: &str,
) -> Result<Value> {
    log(db, role, "login", &account.username)?;
    let token = SaltString::generate(&mut OsRng).to_string();
    sessions()?.insert(
        token.clone(),
        Session {
            guest: false,
            web: project.starts_with("host:"),
            expires: chrono::Utc::now().timestamp() + accounts::SESSION_SECONDS,
            project: project.to_owned(),
            account: format!("g:{}", account.id),
            username: account.username.clone(),
            version: account.version,
            selected_role: None,
            hash: String::new(),
        },
    );
    Ok(json!({"token":token,"role":role,"username":account.username,"roles":crate::rbac::role_set(role)}))
}

/// Sign in again with the same installation account. Sessions are global, so
/// changing projects never requires a second login.
pub(crate) fn resume(db: &Connection, project: &str, token: &str) -> Result<Value> {
    let role = authorize(db, project, token)?;
    let session = sessions()?
        .get(token)
        .cloned()
        .ok_or("Session ended. Sign in again.")?;
    let roles = if session.selected_role.is_some() {
        crate::rbac::role_set("owner")
    } else {
        crate::rbac::role_set(&role)
    };
    Ok(json!({
        "token": token, "role": role, "username": session.username, "roles": roles, "guest": session.guest
    }))
}

pub(crate) fn switch_role(db: &Connection, project: &str, token: &str, input: &Value) -> Result<Value> {
    let role = crate::domain::field(input, "role")?;
    if role != "owner" && !crate::rbac::ROLES.contains(&role) {
        return Err("Choose an assigned project role".into());
    }
    let tx = rusqlite::Transaction::new_unchecked(db, rusqlite::TransactionBehavior::Immediate).map_err(sql)?;
    authorize(&tx, project, token)?;
    let mut active = sessions()?;
    let session = active.get_mut(token)
        .filter(|session| !session.guest)
        .ok_or("Sign in to switch roles")?;
    let owner = accounts::account_by_id(&tx, session.account.trim_start_matches("g:"))?
        .filter(|account| account.owner && account.version == session.version)
        .ok_or("Your account has one assigned role")?;
    set_mcp_role(&tx, &owner, session.web, role)?;
    tx.commit().map_err(sql)?;
    session.selected_role = (role != "owner").then(|| role.to_owned());
    drop(active);
    resume(db, project, token)
}

pub(crate) fn change_password(
    db: &mut Connection,
    project: &str,
    token: &str,
    input: &Value,
) -> Result<Value> {
    let session = sessions()?
        .get(token)
        .filter(|session| !session.guest)
        .cloned()
        .ok_or("Sign in to this project")?;
    authorize(db, project, token)?;
    let current = crate::domain::field(input, "currentPassword")?;
    let new = crate::domain::field(input, "password")?;
    let account = accounts::account_by_id(db, session.account.trim_start_matches("g:"))?
        .ok_or("Sign in again")?;
    accounts::change_password(db, &account.id, current, new)?;
    drop_sessions(&session.account);
    log(db, &session.username, "change_password", "")?;
    Ok(json!(true))
}

pub(crate) fn logout(token: &str) -> Result<()> {
    sessions()?.remove(token);
    Ok(())
}

// A copied project database must not carry working MCP credentials with it.
fn grant_fingerprint(db: &Connection, secret: &str) -> Result<String> {
    let path = db
        .path()
        .filter(|p| !p.is_empty())
        .ok_or("MCP requires a local database")?;
    Ok(digest(&format!("probem-mcp-v3\0{path}\0{secret}")))
}

// An owner's app session spans projects, but each MCP grant follows explicit
// role selections in its own project and transport. Keep the selection in the
// installation database so a project restore cannot undo a restriction.
fn mcp_role_key(db: &Connection, account: &Account, http: bool) -> Result<String> {
    Ok(format!("mcp_role:{}:{}:{}:{}", project_identity(db)?, account.id, account.version, http))
}

fn owner_mcp_role(db: &Connection, account: &Account, http: bool) -> Result<String> {
    let role = db.query_row(
        "SELECT value FROM acct.meta WHERE key=?",
        [mcp_role_key(db, account, http)?],
        |row| row.get::<_, String>(0),
    ).optional().map_err(sql)?.unwrap_or_else(|| crate::rbac::OWNER.to_owned());
    if role != crate::rbac::OWNER && !crate::rbac::valid_role(&role) {
        return Err("Invalid MCP role".into());
    }
    Ok(role)
}

fn set_mcp_role(db: &Connection, account: &Account, http: bool, role: &str) -> Result<()> {
    db.execute(
        "INSERT INTO acct.meta(key,value) VALUES(?,?)
         ON CONFLICT(key) DO UPDATE SET value=excluded.value",
        params![mcp_role_key(db, account, http)?, role],
    ).map_err(sql)?;
    Ok(())
}

const MAX_TOKEN_MINUTES: i64 = 365 * 24 * 60;
const MAX_TOKEN_SECONDS: i64 = MAX_TOKEN_MINUTES * 60;

fn ensure_grants(tx: &Connection) -> Result<()> {
    tx.execute(
        "CREATE TABLE IF NOT EXISTS mcp_grants (
        account TEXT PRIMARY KEY, credential TEXT NOT NULL, fingerprint TEXT UNIQUE NOT NULL,
        writable INTEGER NOT NULL, expires INTEGER NOT NULL)",
        [],
    )
    .map_err(sql)?;
    // Forward migration: earlier builds treated a missing duration as permanent.
    tx.execute(
        "UPDATE mcp_grants SET expires=unixepoch() WHERE expires>unixepoch()+?",
        [MAX_TOKEN_SECONDS],
    )
    .map_err(sql)?;
    Ok(())
}

pub(crate) fn mcp_grant(
    db: &mut Connection,
    project: &str,
    token: &str,
    op: &str,
    input: &Value,
) -> Result<Value> {
    grant(db, project, token, op, input, false)
}

pub(super) fn grant(
    db: &mut Connection,
    project: &str,
    token: &str,
    op: &str,
    input: &Value,
    http: bool,
) -> Result<Value> {
    if http && token.is_empty() {
        return Err("Team login required".into());
    }
    let identity = project_identity(db)?;
    let tx = db
        .transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)
        .map_err(sql)?;
    let role = authorize(&tx, project, token)?;
    if op == "ci_issue"
        && sessions()?.get(token).is_some_and(|session| session.selected_role.is_some()) {
        return Err("Switch to Installation owner to issue an account token".into());
    }
    let ci = matches!(op, "ci_issue" | "ci_revoke");
    if ci && (http || !crate::rbac::is_tester(&role)) {
        return Err("Only a desktop Tester or QA Lead can manage CI tokens".into());
    }
    if op == "mcp_status" {
        if !tx.query_row(
            "SELECT EXISTS(SELECT 1 FROM main.sqlite_schema WHERE type='table' AND name='mcp_grants')",
            [], |r| r.get::<_, bool>(0),
        ).map_err(sql)? {
            return Ok(Value::Null);
        }
    } else {
        ensure_grants(&tx)?;
    }
    let mut effective_role = role.clone();
    let mut member_expiry = i64::MAX;
    let (account, credential, revoke) = if !http && role == "personal" && token.is_empty() {
        ("personal".to_owned(), String::new(), "personal".to_owned())
    } else {
        let session = sessions()?
            .get(token)
            .filter(|s| !s.guest || http)
            .cloned()
            .ok_or("Team login required")?;
        if session.guest {
            member_expiry = tx
                .query_row(
                    "SELECT CASE WHEN expires=0 THEN ? ELSE expires END FROM guest_members WHERE id=?",
                    params![i64::MAX, session.account.trim_start_matches("guest:")],
                    |row| row.get(0),
                )
                .map_err(sql)?;
            let key = format!("http:guest:{}", session.account.trim_start_matches("guest:"));
            let revoke = key.clone();
            (key, digest(&session.hash), revoke)
        } else {
            let account_id = session.account.trim_start_matches("g:").to_owned();
            let account = accounts::account_by_id(&tx, &account_id)?.ok_or("Sign in again")?;
            if let Some(until) = accounts::membership(&tx, &account, &identity)?.and_then(|membership| membership.until) {
                member_expiry = until;
            }
            if account.owner && op == "mcp_issue" {
                set_mcp_role(&tx, &account, http, &role)?;
            } else if account.owner && op == "mcp_status" {
                effective_role = owner_mcp_role(&tx, &account, http)?;
            }
            let key = format!("{}g:{}:{}", if http { "http:" } else { "" }, account.id, account.version);
            (key.clone(), digest(&format!("{}:{}", account.id, account.version)), key)
        }
    };
    let (account, revoke) = if ci { (format!("ci:{account}"), format!("ci:{revoke}")) } else { (account, revoke) };
    let result = match op {
        "mcp_status" => {
            return tx.query_row(
                "SELECT writable,expires FROM mcp_grants WHERE account=? AND credential=?
                 AND expires>unixepoch() AND expires<=unixepoch()+?",
                params![account, credential, MAX_TOKEN_SECONDS],
                |r| Ok(json!({"role":effective_role,"write":r.get::<_,bool>(0)?,"expiresAt":r.get::<_,i64>(1)?})),
            ).optional().map_err(sql).map(|row| row.unwrap_or(Value::Null));
        }
        "mcp_issue" | "ci_issue" => {
            let write = if ci { true } else { input["write"].as_bool().ok_or("Choose an MCP access level")? };
            if write
                && !matches!(
                    role.as_str(),
                    "personal" | "owner" | "lead" | "tester" | "developer"
                )
            {
                return Err(
                    "MCP write access requires Personal, QA Lead, Tester or Developer".into(),
                );
            }
            let minutes = match input.get("durationMinutes") {
                None => 24 * 60,
                Some(value) => value
                    .as_i64()
                    .filter(|m| (1..=MAX_TOKEN_MINUTES).contains(m))
                    .ok_or("Choose a token lifetime between 1 minute and 365 days.")?,
            };
            let mut secret = SaltString::generate(&mut OsRng).to_string();
            let key = if http {
                secret.insert_str(0, if write { "w_" } else { "r_" });
                format!("http:{secret}")
            } else if ci {
                format!("ci:{secret}")
            } else {
                secret.clone()
            };
            let expires: i64 = tx.query_row(
                "INSERT OR REPLACE INTO mcp_grants(account,credential,fingerprint,writable,expires)
                VALUES(?,?,?,?,min(unixepoch()+?,?6)) RETURNING expires",
                params![account, credential, grant_fingerprint(&tx, &key)?, write, minutes * 60, member_expiry],
                |row| row.get(0),
            )
            .map_err(sql)?;
            json!({"token":secret,"expiresAt":(expires != i64::MAX).then_some(expires)})
        }
        "mcp_revoke" | "ci_revoke" => {
            tx.execute("DELETE FROM mcp_grants WHERE account=?", [&revoke])
                .map_err(sql)?;
            Value::Null
        }
        _ => return Err("Invalid grant action".into()),
    };
    log(
        &tx,
        &account,
        op,
        if op == "mcp_issue" {
            if input["write"] == true {
                "write"
            } else {
                "read-only"
            }
        } else {
            ""
        },
    )?;
    accounts::audit(
        &tx,
        Some(&identity),
        None,
        Some(&account),
        op,
        if http { "web" } else { "desktop" },
        true,
        "",
        if input["write"] == true { "write" } else { "read-only" },
    )?;
    tx.commit().map_err(sql)?;
    Ok(result)
}

/// Validate a grant against the live installation account and project
/// membership. Role changes, revocations, password changes and expiry all
/// invalidate access before any side effect.
pub(crate) fn mcp_access(db: &Connection, token: Option<&str>, write: bool) -> Result<String> {
    if token.is_some_and(|value| value.starts_with("ci:")) { return Err("Use an MCP token".into()); }
    scoped_access(db, token, write, false)
}
pub(crate) fn ci_access(db: &Connection, token: &str) -> Result<String> {
    if !token.starts_with("ci:") { return Err("Use a CI import token".into()); }
    scoped_access(db, Some(token), true, false)
}
// A write-capable transport can keep reading after a role downgrade. Actual
// mutations still call mcp_access inside the workspace write transaction.
pub(crate) fn mcp_session_access(db: &Connection, token: Option<&str>, writable: bool) -> Result<String> {
    if token.is_some_and(|value| value.starts_with("ci:")) { return Err("Use an MCP token".into()); }
    scoped_access(db, token, writable, true)
}

fn scoped_access(db: &Connection, token: Option<&str>, write: bool, session: bool) -> Result<String> {
    let token = token
        .filter(|v| !v.trim().is_empty())
        .ok_or("Set PROBEM_MCP_TOKEN for this project")?;
    let fingerprint = grant_fingerprint(db, token)?;
    let denied = "Invalid, expired, revoked or insufficient MCP grant";
    let http = token.starts_with("http:");
    let ci = token.starts_with("ci:");
    let personal = !team(db, &project_identity(db)?)?;
    if !http && personal {
        db.query_row(
            "SELECT 1 FROM mcp_grants WHERE account=? AND fingerprint=? AND expires>unixepoch() AND expires<=unixepoch()+? AND writable>=?",
            params![if ci { "ci:personal" } else { "personal" }, fingerprint, MAX_TOKEN_SECONDS, write],
            |_| Ok(()),
        )
        .map_err(|_| denied)?;
        return Ok("personal".into());
    }
    let (account, credential): (String, String) = db
        .query_row(
            "SELECT account,credential FROM mcp_grants
             WHERE fingerprint=? AND expires>unixepoch() AND expires<=unixepoch()+? AND writable>=?",
            params![fingerprint, MAX_TOKEN_SECONDS, write],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .map_err(|_| denied)?;
    let (project, role) = if let Some(id) = account
        .strip_prefix("http:guest:")
        .filter(|_| http)
    {
        let (role, key): (String, String) = db
            .query_row(
                "SELECT role,credential FROM guest_members WHERE id=? AND (expires=0 OR expires>unixepoch())",
                [id],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .map_err(|_| denied)?;
        if digest(&key) != credential {
            return Err(denied.into());
        }
        (String::new(), role)
    } else {
        let grant_account = if http { account.strip_prefix("http:").ok_or(denied)? }
            else if ci { account.strip_prefix("ci:").ok_or(denied)? }
            else { &account };
        let (id, version) = grant_account
            .strip_prefix("g:")
            .and_then(|rest| rest.rsplit_once(':'))
            .ok_or(denied)?;
        let version: i64 = version.parse().map_err(|_| denied)?;
        let Some(user) = accounts::account_by_id(db, id)? else {
            return Err(denied.into());
        };
        if user.version != version || digest(&format!("{}:{}", user.id, user.version)) != credential
        {
            return Err(denied.into());
        }
        let project = project_identity(db)?;
        let membership = accounts::membership(db, &user, &project)?.ok_or(denied)?;
        if user.owner {
            let role = if ci { crate::rbac::OWNER.to_owned() } else { owner_mcp_role(db, &user, http)? };
            (project, role)
        } else {
            // Temporary lead delegation does grant the delegated role.
            (project, membership.role)
        }
    };
    let _ = project;
    match role.as_str() {
        "owner" | "personal" | "lead" | "tester" | "developer" => Ok(role),
        "viewer" | "pm" if !write || session => Ok(role),
        _ => Err(denied.into()),
    }
}

#[test]
fn mcp_token_duration_is_bounded_before_rotation() {
    let root = tempfile::tempdir().unwrap();
    crate::projects::seed_test_projects(root.path());
    let mut db = super::open(root.path(), "P1").unwrap();
    let first = mcp_grant(
        &mut db,
        "P1",
        "",
        "mcp_issue",
        &json!({"write":false,"durationMinutes":"permanent"}),
    );
    assert!(first.is_err());
    for (minutes, seconds) in [
        (None, 86400),
        (Some(1), 60),
        (Some(525600), 31536000),
    ] {
        let mut request = json!({"write":false});
        if let Some(minutes) = minutes {
            request["durationMinutes"] = json!(minutes);
        }
        let grant = mcp_grant(&mut db, "P1", "", "mcp_issue", &request).unwrap();
        let (expires, remaining): (i64, i64) = db
            .query_row(
                "SELECT expires, expires-unixepoch() FROM mcp_grants",
                [],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .unwrap();
        assert_eq!(grant["expiresAt"], expires);
        assert!((seconds - 2..=seconds).contains(&remaining));
        for bad in [
            json!(0),
            json!(-1),
            json!(525601),
            json!(1.5),
            json!("60"),
            json!("permanent"),
            Value::Null,
        ] {
            assert!(mcp_grant(
                &mut db,
                "P1",
                "",
                "mcp_issue",
                &json!({"write":false,"durationMinutes":bad})
            )
            .is_err());
        }
        let token = grant["token"].as_str();
        assert!(mcp_access(&db, token, false).is_ok());
    }
}

#[test]
fn legacy_permanent_grants_expire_at_validation_and_on_migration() {
    let root = tempfile::tempdir().unwrap();
    crate::projects::seed_test_projects(root.path());
    let mut db = super::open(root.path(), "P1").unwrap();
    let grant = mcp_grant(&mut db, "P1", "", "mcp_issue", &json!({"write":false})).unwrap();
    let token = grant["token"].as_str();
    db.execute("UPDATE mcp_grants SET expires=?", [i64::MAX])
        .unwrap();
    assert!(mcp_access(&db, token, false).is_err());
    db.execute("UPDATE mcp_grants SET expires=unixepoch()+?", [MAX_TOKEN_SECONDS + 1])
        .unwrap();
    assert!(mcp_access(&db, token, false).is_err());
    db.execute("UPDATE mcp_grants SET expires=0", []).unwrap();
    assert!(mcp_access(&db, token, false).is_err());
    db.execute("UPDATE mcp_grants SET expires=?", [i64::MAX])
        .unwrap();
    ensure_grants(&db).unwrap();
    let expires: i64 = db
        .query_row("SELECT expires FROM mcp_grants", [], |r| r.get(0))
        .unwrap();
    let now: i64 = db
        .query_row("SELECT unixepoch()", [], |r| r.get(0))
        .unwrap();
    assert!(expires <= now);
    assert!(mcp_access(&db, token, false).is_err());
    let fresh = mcp_grant(&mut db, "P1", "", "mcp_issue", &json!({"write":false})).unwrap();
    assert!(fresh["expiresAt"].as_i64().unwrap() > now);
    assert!(mcp_access(&db, fresh["token"].as_str(), false).is_ok());
}

#[test]
fn pm_grants_are_read_only_for_desktop_and_http() {
    let root = tempfile::tempdir().unwrap();
    crate::projects::seed_test_projects(root.path());
    let mut db = super::open(root.path(), "P1").unwrap();
    let setup = json!({"role":"lead","lead":"unique-lead-pass","password":"testing-pass"});
    let lead = login(&mut db, "P1", &setup, true).unwrap();
    assert_eq!(lead["role"], "lead");
    let pm = json!({"role":"pm","username":"pm","password":"pm-password"});
    accounts(&mut db, "lead", "add_account", &pm).unwrap();
    let session = login(&mut db, "P1", &pm, false).unwrap();
    assert_eq!(session["role"], "pm");
    let token = session["token"].as_str().unwrap();
    let desktop = mcp_grant(
        &mut db,
        "P1",
        token,
        "mcp_issue",
        &json!({"write":false,"durationMinutes":60}),
    )
    .unwrap();
    let key = desktop["token"].as_str().unwrap();
    assert_eq!(mcp_access(&db, Some(key), false).unwrap(), "pm");
    assert!(mcp_access(&db, Some(key), true).is_err());
    assert!(mcp_grant(
        &mut db,
        "P1",
        token,
        "mcp_issue",
        &json!({"write":true,"durationMinutes":60})
    )
    .is_err());
    let http = grant(
        &mut db,
        "P1",
        token,
        "mcp_issue",
        &json!({"write":false,"durationMinutes":60}),
        true,
    )
    .unwrap();
    let http_key = format!("http:{}", http["token"].as_str().unwrap());
    assert_eq!(mcp_access(&db, Some(&http_key), false).unwrap(), "pm");
    assert!(mcp_access(&db, Some(&http_key), true).is_err());
    accounts(&mut db, "lead", "remove_account", &json!({"username":"pm"})).unwrap();
    assert!(mcp_access(&db, Some(&http_key), false).is_err());
    assert!(mcp_access(&db, Some(key), false).is_err());
}

#[test]
fn mcp_grants_expire_rotate_and_follow_the_account() {
    let root = tempfile::tempdir().unwrap();
    crate::projects::seed_test_projects(root.path());
    let mut db = super::open(root.path(), "P1").unwrap();
    assert!(mcp_access(&db, None, true).is_err());
    assert!(mcp_access(&db, None, false).is_err());
    let personal = mcp_grant(&mut db, "P1", "", "mcp_issue", &json!({"write":false})).unwrap();
    let key = personal["token"].as_str();
    assert_eq!(mcp_access(&db, key, false).unwrap(), "personal");
    assert!(mcp_access(&db, key, true).is_err());
    let db2 = super::open(root.path(), "P2").unwrap();
    assert!(mcp_access(&db2, key, false).is_err());
    assert_ne!(
        grant_fingerprint(&db, key.unwrap()).unwrap(),
        grant_fingerprint(&db2, key.unwrap()).unwrap()
    );
    let setup = json!({"role":"lead","lead":"unique-lead-pass","password":"testing-pass"});
    let lead = login(&mut db, "P1", &setup, true).unwrap();
    assert!(mcp_access(&db, key, false).is_err());
    let lead = lead["token"].as_str().unwrap();
    let issue = |db: &mut Connection, token: &str, write: bool| {
        mcp_grant(
            db,
            "P1",
            token,
            "mcp_issue",
            &json!({"write":write,"durationMinutes":90}),
        )
        .map(|r| r["token"].as_str().unwrap().to_owned())
    };
    assert!(mcp_access(&db, None, false).is_err());
    let write = issue(&mut db, lead, true).unwrap();
    assert_eq!(mcp_access(&db, Some(&write), true).unwrap(), "lead");
    let read = issue(&mut db, lead, false).unwrap();
    assert!(mcp_access(&db, Some(&write), false).is_err());
    let remaining: i64 = db
        .query_row(
            "SELECT expires-unixepoch() FROM mcp_grants WHERE account LIKE 'g:%'",
            [],
            |r| r.get(0),
        )
        .unwrap();
    assert!((5398..=5400).contains(&remaining));
    assert_eq!(mcp_access(&db, Some(&read), false).unwrap(), "lead");
    assert!(mcp_access(&db, Some(&read), true).is_err());
    let dev = json!({"role":"developer","username":"dev","password":"dev-password"});
    accounts(&mut db, "lead", "add_account", &dev).unwrap();
    let session = login(&mut db, "P1", &dev, false).unwrap();
    let token = session["token"].as_str().unwrap();
    let first = issue(&mut db, token, false).unwrap();
    assert!(mcp_access(&db, Some(&first), true).is_err());
    let next = issue(&mut db, token, true).unwrap();
    assert!(mcp_access(&db, Some(&first), false).is_err());
    assert_eq!(mcp_access(&db, Some(&next), true).unwrap(), "developer");
    mcp_grant(&mut db, "P1", token, "mcp_revoke", &json!({})).unwrap();
    assert!(mcp_access(&db, Some(&next), false).is_err());
    assert!(mcp_access(&db, Some(&read), false).is_ok());
    let expires = issue(&mut db, token, true).unwrap();
    db.execute("UPDATE mcp_grants SET expires=unixepoch()", [])
        .unwrap();
    assert!(mcp_access(&db, Some(&expires), false).is_err());
    let changed = issue(&mut db, token, true).unwrap();
    change_password(
        &mut db,
        "P1",
        token,
        &json!({"currentPassword":"dev-password","password":"new-password"}),
    )
    .unwrap();
    assert!(mcp_access(&db, Some(&changed), false).is_err());
}

#[test]
fn installation_owner_can_switch_roles_without_changing_membership() {
    let root = tempfile::tempdir().unwrap();
    crate::projects::seed_test_projects(root.path());
    let mut first = super::open(root.path(), "P1").unwrap();
    let second = super::open(root.path(), "P2").unwrap();
    accounts::enroll_owner(&mut first, "local-owner", "test-password").unwrap();
    accounts::add_account(&mut first, "P1", "local-viewer", "test-password", "viewer").unwrap();
    let user = |name| json!({"username":name,"password":"test-password"});
    let original = login(&mut first, "P1", &user("local-owner"), false).unwrap();
    let token = original["token"].as_str().unwrap();
    let viewer = login(&mut first, "P1", &user("local-viewer"), false).unwrap();
    let viewer_token = viewer["token"].as_str().unwrap();

    assert!(switch_role(&first, "P1", viewer_token, &json!({"role":"lead"})).is_err());
    assert!(switch_role(&first, "P1", token, &json!({"role":"personal"})).is_err());
    let selected = switch_role(&first, "P1", token, &json!({"role":"viewer"})).unwrap();
    assert_eq!(selected["token"], token);
    assert_eq!(selected["role"], "viewer");
    assert_eq!(selected["roles"], json!(crate::rbac::ROLES));
    let role = authorize(&second, "P2", token).unwrap();
    assert_eq!(role, "viewer");
    assert!(crate::rbac::require(&role, "sign", crate::rbac::Channel::Desktop).is_err());
    let reader = mcp_grant(&mut first, "P1", token, "mcp_issue", &json!({"write":false})).unwrap();
    let key = reader["token"].as_str();
    assert_eq!(mcp_access(&first, key, false).unwrap(), "viewer");
    assert!(mcp_grant(&mut first, "P1", token, "mcp_issue", &json!({"write":true})).is_err());
    assert!(mcp_grant(&mut first, "P1", token, "ci_issue", &json!({})).is_err());
    assert_eq!(recovery_role(&second, "P2", token).unwrap(), "viewer");
    assert_eq!(switch_role(&second, "P2", token, &json!({"role":"owner"})).unwrap()["role"], "owner");
    assert_eq!(authorize(&first, "P1", token).unwrap(), "owner");
    assert_eq!(mcp_access(&first, key, false).unwrap(), "viewer");
    switch_role(&first, "P1", token, &json!({"role":"owner"})).unwrap();
    assert_eq!(mcp_access(&first, key, false).unwrap(), "owner");
    assert!(mcp_session_access(&first, key, true).is_err());
    assert!(mcp_access(&first, key, true).is_err());
}

#[test]
fn owner_mcp_grants_follow_only_explicit_project_and_channel_switches() {
    let root = tempfile::tempdir().unwrap();
    crate::projects::seed_test_projects(root.path());
    let mut db = super::open(root.path(), "P1").unwrap();
    accounts::enroll_owner(&mut db, "fixture-owner", "test-password").unwrap();
    let credentials = json!({"username":"fixture-owner","password":"test-password"});
    let desktop = login(&mut db, "P1", &credentials, false).unwrap();
    let token = desktop["token"].as_str().unwrap();
    let host = "host:fixture:P1";
    let web = login(&mut db, host, &credentials, false).unwrap();
    let browser = web["token"].as_str().unwrap();
    let status = |db: &mut Connection, token| mcp_grant(db, "P1", token, "mcp_status", &json!({})).unwrap();
    assert!(status(&mut db, token).is_null());
    let input = json!({"write":true});
    let remote = grant(&mut db, host, browser, "mcp_issue", &input, true).unwrap();
    let http = format!("http:{}", remote["token"].as_str().unwrap());
    switch_role(&db, "P1", token, &json!({"role":"developer"})).unwrap();
    let issued = mcp_grant(&mut db, "P1", token, "mcp_issue", &input).unwrap();
    let key = issued["token"].as_str();
    assert_eq!(mcp_access(&db, key, true).unwrap(), "developer");
    switch_role(&db, "P1", token, &json!({"role":"viewer"})).unwrap();
    assert_eq!(mcp_session_access(&db, key, true).unwrap(), "viewer");
    assert!(mcp_access(&db, key, true).is_err());
    assert_eq!(mcp_access(&db, Some(&http), true).unwrap(), "owner");
    switch_role(&db, host, browser, &json!({"role":"pm"})).unwrap();
    assert_eq!(mcp_session_access(&db, Some(&http), true).unwrap(), "pm");
    assert!(mcp_access(&db, Some(&http), true).is_err());
    logout(token).unwrap();
    drop(db);
    let mut db = super::open(root.path(), "P1").unwrap();
    let fresh = login(&mut db, "P1", &credentials, false).unwrap();
    let token = fresh["token"].as_str().unwrap();
    assert_eq!(status(&mut db, token), json!({"role":"viewer","write":true,"expiresAt":issued["expiresAt"]}));
    assert!(mcp_access(&db, key, true).is_err());
    switch_role(&db, "P1", token, &json!({"role":"owner"})).unwrap();
    assert_eq!(mcp_access(&db, key, true).unwrap(), "owner");
    mcp_grant(&mut db, "P1", token, "mcp_revoke", &json!({})).unwrap();
    assert!(status(&mut db, token).is_null());
    assert!(mcp_session_access(&db, key, true).is_err());
    assert_eq!(mcp_session_access(&db, Some(&http), true).unwrap(), "pm");
}
