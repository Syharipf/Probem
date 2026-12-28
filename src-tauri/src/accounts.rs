//! Installation-wide account identity and project membership.
//!
//! Accounts live once per desktop/Host installation. A membership owns exactly
//! one project role; the separately enrolled owner holds the full role set.
//! Ordinary accounts keep the same role wherever they are members. Temporary
//! lead delegation has a backend-enforced expiry.
//!
//! The account database is attached to workspace connections under the `acct`
//! schema so authorization always sees the same installation identity, even
//! while switching projects.
pub mod owner_import;
pub(crate) mod identity;

use crate::domain::Result;
use argon2::{password_hash::SaltString, Argon2, PasswordHash, PasswordHasher, PasswordVerifier};
use rand_core::OsRng;
use rusqlite::{params, Connection, OptionalExtension, Transaction, TransactionBehavior};
use serde_json::{json, Value};
use std::path::Path;

pub const TEMP_LEAD_MAX_MINUTES: i64 = 7 * 24 * 60;
pub const SESSION_SECONDS: i64 = 8 * 3600;
const DB: &str = "accounts.sqlite";

#[derive(Clone, Debug, PartialEq)]
pub struct Account {
    pub id: String,
    pub username: String,
    pub role: String,
    pub owner: bool,
    pub version: i64,
}

#[derive(Clone, Debug, PartialEq)]
pub struct Membership {
    pub role: String,
    pub temporary: bool,
    pub until: Option<i64>,
}

fn sql(_: rusqlite::Error) -> String {
    "Cannot access account storage.".into()
}

fn now() -> i64 {
    chrono::Utc::now().timestamp()
}

/// Installation data root shared by the desktop app, Host and MCP.
pub fn installation_root() -> Result<std::path::PathBuf> {
    if let Some(root) = std::env::var_os("PROBEM_DATA_DIR").filter(|v| !v.is_empty()) {
        return Ok(std::path::PathBuf::from(root));
    }
    let base = if cfg!(target_os = "windows") {
        std::env::var_os("APPDATA").map(std::path::PathBuf::from)
    } else if cfg!(target_os = "macos") {
        std::env::var_os("HOME")
            .map(|home| std::path::PathBuf::from(home).join("Library/Application Support"))
    } else {
        std::env::var_os("XDG_DATA_HOME")
            .filter(|v| !v.is_empty())
            .map(std::path::PathBuf::from)
            .or_else(|| {
                std::env::var_os("HOME")
                    .map(|home| std::path::PathBuf::from(home).join(".local/share"))
            })
    }
    .ok_or("Cannot resolve the installation data directory")?;
    // Matches Tauri's app_data_dir for the desktop bundle identifier so the
    // desktop, Host and MCP processes share one account database.
    Ok(base.join("com.axiom.qa"))
}

fn guard(db: &Connection) -> Result<()> {
    db.execute_batch("PRAGMA trusted_schema=OFF;").map_err(sql)
}

fn create(db: &Connection) -> Result<()> {
    db.execute_batch(
        "CREATE TABLE IF NOT EXISTS acct.accounts(
            id TEXT PRIMARY KEY,
            username TEXT NOT NULL UNIQUE COLLATE NOCASE,
            hash TEXT NOT NULL,
            role TEXT NOT NULL DEFAULT 'viewer',
            owner INTEGER NOT NULL DEFAULT 0,
            disabled INTEGER NOT NULL DEFAULT 0,
            version INTEGER NOT NULL DEFAULT 1,
            created INTEGER NOT NULL,
            updated INTEGER NOT NULL
         );
         CREATE TABLE IF NOT EXISTS acct.memberships(
            account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
            project TEXT NOT NULL,
            role TEXT NOT NULL,
            temp_role TEXT,
            temp_until INTEGER,
            created INTEGER NOT NULL,
            updated INTEGER NOT NULL,
            PRIMARY KEY(account_id, project)
         );
         CREATE TABLE IF NOT EXISTS acct.projects(
            project TEXT PRIMARY KEY,
            team INTEGER NOT NULL DEFAULT 0,
            created INTEGER NOT NULL
         );
         CREATE TABLE IF NOT EXISTS acct.meta(key TEXT PRIMARY KEY, value TEXT NOT NULL);
         CREATE TABLE IF NOT EXISTS acct.audit(
            id INTEGER PRIMARY KEY,
            at INTEGER NOT NULL,
            project TEXT,
            account_id TEXT,
            account TEXT,
            action TEXT NOT NULL,
            channel TEXT NOT NULL,
            result TEXT NOT NULL,
            reason TEXT,
            detail TEXT
         );",
    )
    .map_err(sql)?;
    // Older installs may predate the global role column.
    if db
        .query_row(
            "SELECT EXISTS(SELECT 1 FROM pragma_table_info('accounts','acct') WHERE name='role')",
            [],
            |r| r.get::<_, bool>(0),
        )
        .unwrap_or(false)
        == false
    {
        let _ = db.execute(
            "ALTER TABLE acct.accounts ADD COLUMN role TEXT NOT NULL DEFAULT 'viewer'",
            [],
        );
    }
    Ok(())
}

fn attached(db: &Connection) -> Result<bool> {
    let mut stmt = db.prepare("PRAGMA database_list").map_err(sql)?;
    let rows = stmt.query_map([], |r| r.get::<_, String>(1)).map_err(sql)?;
    for name in rows {
        if name.map_err(sql)? == "acct" {
            return Ok(true);
        }
    }
    Ok(false)
}

/// Attach (and initialize) the installation account database on a workspace
/// connection. Safe to call once per connection.
pub fn attach(db: &Connection, root: &Path) -> Result<()> {
    if attached(db)? {
        return Ok(());
    }
    std::fs::create_dir_all(root).map_err(|_| "Cannot create account storage.")?;
    let path = root.join(DB);
    if !path
        .try_exists()
        .map_err(|_| "Cannot inspect installation account storage")?
    {
        let mut options = std::fs::OpenOptions::new();
        options.write(true).create_new(true);
        #[cfg(unix)]
        {
            use std::os::unix::fs::OpenOptionsExt;
            options.mode(0o600);
        }
        match options.open(&path) {
            Ok(_) => {}
            Err(error) if error.kind() == std::io::ErrorKind::AlreadyExists => {}
            Err(_) => return Err("Cannot create installation account storage".into()),
        }
    }
    if !std::fs::symlink_metadata(&path)
        .map_err(|_| "Cannot access installation account storage")?
        .is_file()
    {
        return Err("Installation account storage must be a regular file".into());
    }
    if db.is_readonly(rusqlite::MAIN_DB).map_err(sql)? {
        // Initialize separately because SQLite inherits the main connection's
        // access flags when opening an attached database.
        open(root)?;
    }
    let path = path.to_str().ok_or("Invalid account directory")?;
    db.execute("ATTACH DATABASE ?1 AS acct", [path])
        .map_err(sql)?;
    guard(db)?;
    let initialized: bool = db.query_row(
        "SELECT EXISTS(SELECT 1 FROM acct.sqlite_schema WHERE type='table' AND name='accounts')",
        [], |row| row.get(0)
    ).map_err(sql)?;
    if !initialized {
        create(db)?;
    }
    db.execute_batch(
        "CREATE TABLE IF NOT EXISTS acct.notifications(
            id INTEGER PRIMARY KEY,
            project TEXT NOT NULL,
            account_id TEXT NOT NULL,
            kind TEXT NOT NULL,
            defect_id INTEGER NOT NULL,
            job INTEGER NOT NULL,
            title TEXT NOT NULL,
            created_at TEXT NOT NULL,
            dismissed_at TEXT,
            UNIQUE(project,account_id,job,kind)
         );
         CREATE INDEX IF NOT EXISTS acct.notifications_recipient
            ON notifications(project,account_id,dismissed_at,id DESC);",
    )
    .map_err(sql)?;
    identity::initialize(db)
}

/// Standalone account connection. Tables are also under `acct`, so the same
/// SQL works for desktop, Host and tests.
pub fn open(path: &Path) -> Result<Connection> {
    let db = Connection::open_in_memory().map_err(sql)?;
    db.busy_timeout(std::time::Duration::from_secs(5))
        .map_err(sql)?;
    attach(&db, path)?;
    Ok(db)
}

/// Account database next to the project catalog in the installation root.
fn hashed(pass: &str) -> Result<String> {
    Argon2::default()
        .hash_password(pass.as_bytes(), &SaltString::generate(&mut OsRng))
        .map_err(|_| "Credential setup failed".to_owned())
        .map(|h| h.to_string())
}

pub fn valid_password(pass: &str) -> Result<()> {
    if (10..=256).contains(&pass.trim().len()) && pass.len() <= 256 {
        Ok(())
    } else {
        Err("Use passwords of 10–256 bytes".into())
    }
}

pub fn username(value: &Value) -> Result<String> {
    let name = value["username"]
        .as_str()
        .ok_or("Enter a username")?
        .to_ascii_lowercase();
    if name.is_empty()
        || name.len() > 48
        || !name
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b"._-".contains(&b))
    {
        return Err("Use 1–48 letters, digits, dots, underscores or hyphens".into());
    }
    Ok(name)
}

fn clean(text: &str, limit: usize) -> String {
    text.chars()
        .filter(|c| !c.is_control())
        .take(limit)
        .collect()
}

pub fn audit(
    db: &Connection,
    project: Option<&str>,
    account_id: Option<&str>,
    account: Option<&str>,
    action: &str,
    channel: &str,
    ok: bool,
    reason: &str,
    detail: &str,
) -> Result<()> {
    // Secrets and password material never reach the trail.
    db.execute(
        "INSERT INTO acct.audit(at,project,account_id,account,action,channel,result,reason,detail)
         VALUES(?,?,?,?,?,?,?,?,?)",
        params![
            now(),
            project,
            account_id,
            account,
            clean(action, 64),
            clean(channel, 16),
            if ok { "allow" } else { "deny" },
            clean(reason, 512),
            clean(detail, 512)
        ],
    )
    .map_err(sql)?;
    db.execute(
        "DELETE FROM acct.audit WHERE id<=COALESCE((SELECT id FROM acct.audit ORDER BY id DESC LIMIT 1 OFFSET 2000),0)",
        [],
    )
    .map_err(sql)?;
    Ok(())
}

pub fn owner_exists(db: &Connection) -> Result<bool> {
    db.query_row(
        "SELECT EXISTS(SELECT 1 FROM acct.accounts WHERE owner=1 AND disabled=0)",
        [],
        |r| r.get::<_, bool>(0),
    )
    .map_err(sql)
}

fn row_account(r: &rusqlite::Row<'_>) -> rusqlite::Result<Account> {
    Ok(Account {
        id: r.get(0)?,
        username: r.get(1)?,
        role: r.get(2)?,
        owner: r.get(3)?,
        version: r.get(4)?,
    })
}

pub fn find_account(db: &Connection, username: &str) -> Result<Option<Account>> {
    db.query_row(
        "SELECT id,username,role,owner,version FROM acct.accounts WHERE username=? COLLATE NOCASE AND disabled=0",
        [username],
        row_account,
    )
    .optional()
    .map_err(sql)
}

pub fn authenticate(db: &Connection, name: &str, pass: &str) -> Result<Account> {
    let (account, hash): (Account, String) = db
        .query_row(
            "SELECT id,username,role,owner,version,hash FROM acct.accounts WHERE username=? COLLATE NOCASE AND disabled=0",
            [name],
            |r| Ok((row_account(r)?, r.get(5)?)),
        )
        .map_err(|_| "Invalid login".to_owned())?;
    if Argon2::default()
        .verify_password(
            pass.as_bytes(),
            &PasswordHash::new(&hash).map_err(|_| "Invalid login")?,
        )
        .is_err()
    {
        return Err("Invalid login".into());
    }
    Ok(account)
}

pub fn account_by_id(db: &Connection, id: &str) -> Result<Option<Account>> {
    db.query_row(
        "SELECT id,username,role,owner,version FROM acct.accounts WHERE id=? AND disabled=0",
        [id],
        row_account,
    )
    .optional()
    .map_err(sql)
}

pub fn membership(db: &Connection, account: &Account, project: &str) -> Result<Option<Membership>> {
    if account.owner {
        return Ok(Some(Membership {
            role: crate::rbac::OWNER.into(),
            temporary: false,
            until: None,
        }));
    }
    let row: Option<(String, Option<String>, Option<i64>)> = db
        .query_row(
            "SELECT role,temp_role,temp_until FROM acct.memberships WHERE account_id=? AND project=?",
            params![account.id, project],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
        )
        .optional()
        .map_err(sql)?;
    Ok(row.map(|(role, temp, until)| {
        let active = temp.is_some() && until.is_some_and(|end| end > now());
        Membership {
            role: if active {
                temp.clone().unwrap_or_else(|| role.clone())
            } else {
                role
            },
            temporary: active,
            until: if active { until } else { None },
        }
    }))
}

#[cfg(test)]
pub fn role_for(db: &Connection, account_id: &str, project: &str) -> Result<Option<Membership>> {
    let Some(account) = account_by_id(db, account_id)? else {
        return Ok(None);
    };
    membership(db, &account, project)
}

pub fn project_team(db: &Connection, project: &str) -> Result<bool> {
    db.query_row(
        "SELECT EXISTS(SELECT 1 FROM acct.projects WHERE project=? AND team=1)
         OR EXISTS(SELECT 1 FROM acct.memberships WHERE project=?)",
        params![project, project],
        |r| r.get::<_, bool>(0),
    )
    .map_err(sql)
}

pub fn ensure_project(db: &Connection, project: &str, team: bool) -> Result<()> {
    db.execute(
        "INSERT INTO acct.projects(project,team,created) VALUES(?,?,?)
         ON CONFLICT(project) DO UPDATE SET team=max(team,excluded.team)",
        params![project, team, now()],
    )
    .map_err(sql)?;
    Ok(())
}

/// Explicit owner enrollment. The caller must already have authenticated a
/// verified legacy QA Lead in an installation-local project; this function
/// cannot be reached anonymously.
#[cfg(test)]
pub fn enroll_owner(db: &mut Connection, name: &str, pass: &str) -> Result<Account> {
    valid_password(pass)?;
    let tx = db
        .transaction_with_behavior(TransactionBehavior::Immediate)
        .map_err(sql)?;
    if owner_exists(&tx)? {
        return Err("An installation owner is already enrolled".into());
    }
    let name = username(&json!({"username":name}))?;
    if find_account(&tx, &name)?.is_some() {
        return Err("That username is already in use. Choose another owner name.".into());
    }
    let id = uuid::Uuid::new_v4().simple().to_string();
    let hash = hashed(pass)?;
    tx.execute(
        "INSERT INTO acct.accounts(id,username,hash,role,owner,disabled,version,created,updated) VALUES(?,?,?,'lead',1,0,1,?,?)",
        params![id, name, hash, now(), now()],
    )
    .map_err(sql)?;
    tx.execute(
        "INSERT INTO acct.meta(key,value) VALUES('owner_enrolled_at',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
        [now().to_string()],
    )
    .map_err(sql)?;
    audit(
        &tx,
        None,
        Some(&id),
        Some(&name),
        "owner_enroll",
        "desktop",
        true,
        "",
        "separate owner enrollment from verified legacy QA Lead",
    )?;
    tx.commit().map_err(sql)?;
    Ok(Account {
        id,
        username: name,
        role: "lead".into(),
        owner: true,
        version: 1,
    })
}

pub fn add_account(
    db: &mut Connection,
    project: &str,
    name: &str,
    pass: &str,
    role: &str,
) -> Result<Account> {
    if !crate::rbac::valid_role(role) {
        return Err("Choose lead, tester, developer, pm or viewer".into());
    }
    let name = username(&json!({"username":name}))?;
    valid_password(pass)?;
    let tx = db
        .transaction_with_behavior(TransactionBehavior::Immediate)
        .map_err(sql)?;
    if find_account(&tx, &name)?.is_some() {
        return Err(
            "That username already exists. Add the existing account to this project instead."
                .into(),
        );
    }
    let id = uuid::Uuid::new_v4().simple().to_string();
    let hash = hashed(pass)?;
    tx.execute(
        "INSERT INTO acct.accounts(id,username,hash,role,owner,disabled,version,created,updated) VALUES(?,?,?,?,0,0,1,?,?)",
        params![id, name, hash, role, now(), now()],
    )
    .map_err(sql)?;
    tx.execute(
        "INSERT INTO acct.memberships(account_id,project,role,temp_role,temp_until,created,updated) VALUES(?,?,?,NULL,NULL,?,?)",
        params![id, project, role, now(), now()],
    )
    .map_err(sql)?;
    ensure_project(&tx, project, true)?;
    audit(
        &tx,
        Some(project),
        Some(&id),
        Some(&name),
        "add_member",
        "desktop",
        true,
        "",
        role,
    )?;
    tx.commit().map_err(sql)?;
    Ok(Account {
        id,
        username: name,
        role: role.into(),
        owner: false,
        version: 1,
    })
}

/// Create the legacy-compatible lead and tester identities atomically. Used
/// only for the explicit first-time team setup of an installation-local
/// project. Global usernames must still be unique.
pub fn seed_team(
    db: &mut Connection,
    project: &str,
    lead: &str,
    lead_pass: &str,
    tester_pass: &str,
) -> Result<Account> {
    valid_password(lead_pass)?;
    valid_password(tester_pass)?;
    if lead_pass == tester_pass {
        return Err("Choose distinct lead and tester passwords".into());
    }
    let lead_name = username(&json!({"username":lead}))?;
    let tx = db
        .transaction_with_behavior(TransactionBehavior::Immediate)
        .map_err(sql)?;
    if project_team(&tx, project)? {
        return Err("Project already configured".into());
    }
    let create = |name: &str, pass: &str, role: &str| -> Result<(String, String)> {
        if find_account(&tx, name)?.is_some() {
            return Err("That username is already used in this installation. Enroll the owner or add members to this project instead.".into());
        }
        let id = uuid::Uuid::new_v4().simple().to_string();
        let hash = hashed(pass)?;
        tx.execute(
            "INSERT INTO acct.accounts(id,username,hash,role,owner,disabled,version,created,updated) VALUES(?,?,?,?,0,0,1,?,?)",
            params![id, name, hash, role, now(), now()],
        )
        .map_err(sql)?;
        tx.execute(
            "INSERT INTO acct.memberships(account_id,project,role,temp_role,temp_until,created,updated) VALUES(?,?,?,NULL,NULL,?,?)",
            params![id, project, role, now(), now()],
        )
        .map_err(sql)?;
        Ok((id, name.to_owned()))
    };
    let (lead_id, lead_username) = create(&lead_name, lead_pass, "lead")?;
    create("tester", tester_pass, "tester")?;
    ensure_project(&tx, project, true)?;
    audit(
        &tx,
        Some(project),
        Some(&lead_id),
        Some(&lead_username),
        "setup",
        "desktop",
        true,
        "",
        "lead,tester",
    )?;
    tx.commit().map_err(sql)?;
    Ok(Account {
        id: lead_id,
        username: lead_username,
        role: "lead".into(),
        owner: false,
        version: 1,
    })
}

/// Import an authenticated legacy project account. The password hash comes
/// from the old workspace, so no credential is copied in plain text.
pub fn import_legacy(
    db: &mut Connection,
    project: &str,
    name: &str,
    hash: &str,
    role: &str,
) -> Result<Account> {
    if !crate::rbac::valid_role(role) {
        return Err("Legacy account has an unsupported role".into());
    }
    let name = username(&json!({"username":name}))?;
    let tx = db
        .transaction_with_behavior(TransactionBehavior::Immediate)
        .map_err(sql)?;
    if let Some(existing) = find_account(&tx, &name)? {
        audit(
            &tx,
            Some(project),
            Some(&existing.id),
            Some(&name),
            "legacy_import",
            "desktop",
            false,
            "Account name already exists in the installation",
            "",
        )?;
        return Err("This legacy account name collides with an existing installation account. Sign in with the existing account or ask the owner to merge membership.".into());
    }
    let id = uuid::Uuid::new_v4().simple().to_string();
    tx.execute(
        "INSERT INTO acct.accounts(id,username,hash,role,owner,disabled,version,created,updated) VALUES(?,?,?,?,0,0,1,?,?)",
        params![id, name, hash, role, now(), now()],
    )
    .map_err(sql)?;
    tx.execute(
        "INSERT INTO acct.memberships(account_id,project,role,temp_role,temp_until,created,updated) VALUES(?,?,?,NULL,NULL,?,?)",
        params![id, project, role, now(), now()],
    )
    .map_err(sql)?;
    tx.execute(
        "INSERT INTO acct.meta(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
        params![format!("legacy:{id}"), project],
    )
    .map_err(sql)?;
    ensure_project(&tx, project, true)?;
    audit(
        &tx,
        Some(project),
        Some(&id),
        Some(&name),
        "legacy_import",
        "desktop",
        true,
        "",
        role,
    )?;
    tx.commit().map_err(sql)?;
    Ok(Account {
        id,
        username: name,
        role: role.into(),
        owner: false,
        version: 1,
    })
}

pub fn add_membership(
    db: &mut Connection,
    project: &str,
    username: &str,
    expected_role: Option<&str>,
) -> Result<Account> {
    let tx = db
        .transaction_with_behavior(TransactionBehavior::Immediate)
        .map_err(sql)?;
    let account = find_account(&tx, username)?.ok_or("Unknown account")?;
    if account.owner {
        return Err("The installation owner already has every project".into());
    }
    if let Some(role) = expected_role.filter(|role| *role != account.role) {
        audit(
            &tx,
            Some(project),
            Some(&account.id),
            Some(&account.username),
            "add_membership",
            "desktop",
            false,
            "An account keeps one role across projects",
            role,
        )?;
        return Err(format!(
            "This account is a {}. An identity keeps the same role across projects.",
            account.role
        ));
    }
    let exists: bool = tx
        .query_row(
            "SELECT EXISTS(SELECT 1 FROM acct.memberships WHERE account_id=? AND project=?)",
            params![account.id, project],
            |r| r.get(0),
        )
        .map_err(sql)?;
    if exists {
        return Err("That account is already a member of this project".into());
    }
    tx.execute(
        "INSERT INTO acct.memberships(account_id,project,role,temp_role,temp_until,created,updated) VALUES(?,?,?,NULL,NULL,?,?)",
        params![account.id, project, account.role, now(), now()],
    )
    .map_err(sql)?;
    ensure_project(&tx, project, true)?;
    audit(
        &tx,
        Some(project),
        Some(&account.id),
        Some(&account.username),
        "add_membership",
        "desktop",
        true,
        "",
        &account.role,
    )?;
    tx.commit().map_err(sql)?;
    Ok(account)
}

fn permanent_leads(tx: &Transaction<'_>, project: &str, except: &str) -> Result<i64> {
    tx.query_row(
        "SELECT COUNT(*) FROM acct.memberships m JOIN acct.accounts a ON a.id=m.account_id
         WHERE m.project=? AND m.role='lead' AND a.owner=0 AND a.disabled=0 AND m.account_id<>?",
        params![project, except],
        |r| r.get(0),
    )
    .map_err(sql)
}

fn bump(tx: &Transaction<'_>, account_id: &str) -> Result<()> {
    tx.execute(
        "UPDATE acct.accounts SET version=version+1,updated=? WHERE id=?",
        params![now(), account_id],
    )
    .map_err(sql)?;
    Ok(())
}

/// Change an ordinary account's role for every project it belongs to. The
/// identity keeps one role across authorized memberships, so this is the only
/// role assignment path. Every project must keep a permanent lead.
pub fn set_role(
    db: &mut Connection,
    project: &str,
    account_id: &str,
    role: &str,
) -> Result<Account> {
    if !crate::rbac::valid_role(role) {
        return Err("Choose lead, tester, developer, pm or viewer".into());
    }
    let tx = db
        .transaction_with_behavior(TransactionBehavior::Immediate)
        .map_err(sql)?;
    let account = account_by_id(&tx, account_id)?.ok_or("Unknown account")?;
    if account.owner {
        return Err("The installation owner keeps all project roles".into());
    }
    let included: bool = tx
        .query_row(
            "SELECT EXISTS(SELECT 1 FROM acct.memberships WHERE account_id=? AND project=?)",
            params![account_id, project],
            |r| r.get(0),
        )
        .map_err(sql)?;
    if !included {
        return Err("That account is not a member of this project".into());
    }
    if account.role != role {
        let mut stmt = tx
            .prepare("SELECT project FROM acct.memberships WHERE account_id=? AND role='lead'")
            .map_err(sql)?;
        let projects = stmt
            .query_map([account_id], |r| r.get::<_, String>(0))
            .map_err(sql)?
            .collect::<rusqlite::Result<Vec<_>>>()
            .map_err(sql)?;
        drop(stmt);
        if role != "lead" {
            for project in projects {
                if permanent_leads(&tx, &project, account_id)? == 0 {
                    return Err("Keep at least one permanent QA Lead in every project".into());
                }
            }
        }
        tx.execute(
            "UPDATE acct.accounts SET role=?,updated=? WHERE id=?",
            params![role, now(), account_id],
        )
        .map_err(sql)?;
        tx.execute(
            "UPDATE acct.memberships SET role=?,temp_role=NULL,temp_until=NULL,updated=? WHERE account_id=?",
            params![role, now(), account_id],
        )
        .map_err(sql)?;
    }
    bump(&tx, account_id)?;
    audit(
        &tx,
        Some(project),
        Some(account_id),
        Some(&account.username),
        "set_role",
        "desktop",
        true,
        "",
        role,
    )?;
    tx.commit().map_err(sql)?;
    Ok(Account {
        role: role.into(),
        ..account
    })
}

pub fn remove_member(db: &mut Connection, project: &str, account_id: &str) -> Result<Account> {
    let tx = db
        .transaction_with_behavior(TransactionBehavior::Immediate)
        .map_err(sql)?;
    let account = account_by_id(&tx, account_id)?.ok_or("Unknown account")?;
    if account.owner {
        return Err("The installation owner cannot be removed".into());
    }
    let current: String = tx
        .query_row(
            "SELECT role FROM acct.memberships WHERE account_id=? AND project=?",
            params![account_id, project],
            |r| r.get(0),
        )
        .map_err(|_| "That account is not a member of this project".to_owned())?;
    if current == "lead" && permanent_leads(&tx, project, account_id)? == 0 {
        return Err("Keep at least one permanent QA Lead in this project".into());
    }
    tx.execute(
        "DELETE FROM acct.memberships WHERE account_id=? AND project=?",
        params![account_id, project],
    )
    .map_err(sql)?;
    bump(&tx, account_id)?;
    audit(
        &tx,
        Some(project),
        Some(account_id),
        Some(&account.username),
        "remove_member",
        "desktop",
        true,
        "",
        "",
    )?;
    tx.commit().map_err(sql)?;
    Ok(account)
}

pub fn delegate_lead(
    db: &mut Connection,
    project: &str,
    account_id: &str,
    minutes: i64,
) -> Result<i64> {
    if !(1..=TEMP_LEAD_MAX_MINUTES).contains(&minutes) {
        return Err("Temporary lead delegation must be 1 minute to 7 days".into());
    }
    let tx = db
        .transaction_with_behavior(TransactionBehavior::Immediate)
        .map_err(sql)?;
    let account = account_by_id(&tx, account_id)?.ok_or("Unknown account")?;
    if account.owner {
        return Err("The installation owner already holds every role".into());
    }
    if tx
        .execute(
            "UPDATE acct.memberships SET temp_role='lead',temp_until=?,updated=? WHERE account_id=? AND project=?",
            params![now() + minutes * 60, now(), account_id, project],
        )
        .map_err(sql)?
        != 1
    {
        return Err("That account is not a member of this project".into());
    }
    let until: i64 = tx
        .query_row(
            "SELECT temp_until FROM acct.memberships WHERE account_id=? AND project=?",
            params![account_id, project],
            |r| r.get(0),
        )
        .map_err(sql)?;
    bump(&tx, account_id)?;
    audit(
        &tx,
        Some(project),
        Some(account_id),
        Some(&account.username),
        "delegate_lead",
        "desktop",
        true,
        "",
        &until.to_string(),
    )?;
    tx.commit().map_err(sql)?;
    Ok(until)
}

pub fn clear_delegation(db: &mut Connection, project: &str, account_id: &str) -> Result<()> {
    let tx = db
        .transaction_with_behavior(TransactionBehavior::Immediate)
        .map_err(sql)?;
    tx.execute(
        "UPDATE acct.memberships SET temp_role=NULL,temp_until=NULL,updated=? WHERE account_id=? AND project=?",
        params![now(), account_id, project],
    )
    .map_err(sql)?;
    bump(&tx, account_id)?;
    let account = account_by_id(&tx, account_id)?;
    audit(
        &tx,
        Some(project),
        Some(account_id),
        account.as_ref().map(|a| a.username.as_str()),
        "clear_delegation",
        "desktop",
        true,
        "",
        "",
    )?;
    tx.commit().map_err(sql)?;
    Ok(())
}

fn roles_for(owner: bool, role: &str) -> Vec<&'static str> {
    if owner {
        crate::rbac::ROLES.to_vec()
    } else {
        crate::rbac::role_set(role)
    }
}

pub fn list_members(db: &Connection, project: &str) -> Result<Value> {
    let mut stmt = db
        .prepare(
            "SELECT a.id,a.username,a.role,a.owner,m.role,m.temp_role,m.temp_until,
                    EXISTS(SELECT 1 FROM acct.memberships x WHERE x.account_id=a.id AND x.project=?)
             FROM acct.accounts a LEFT JOIN acct.memberships m ON m.account_id=a.id AND m.project=?
             WHERE a.disabled=0 ORDER BY a.owner DESC,a.username",
        )
        .map_err(sql)?;
    let rows = stmt
        .query_map(params![project, project], |r| {
            let owner: bool = r.get(3)?;
            let role: String = r.get(2)?;
            let temp: Option<String> = r.get(5)?;
            let until: Option<i64> = r.get(6)?;
            let member: bool = r.get(7)?;
            let active = member && until.is_some_and(|end| end > now());
            Ok(json!({
                "id": r.get::<_,String>(0)?,
                "username": r.get::<_,String>(1)?,
                "owner": owner,
                "builtin": owner,
                "role": if owner { crate::rbac::OWNER } else { &role },
                "roles": roles_for(owner, &role),
                "temporaryLead": active && temp.as_deref()==Some("lead"),
                "temporaryUntil": if active { until } else { None },
                "member": owner || member
            }))
        })
        .map_err(sql)?
        .collect::<rusqlite::Result<Vec<_>>>()
        .map_err(sql)?;
    Ok(json!(rows))
}

/// Active installation accounts that are members of this project. The
/// project-wide installation owner is always eligible; invite-only guests and
/// accounts with no project membership are omitted.
pub fn assignable_members(db: &Connection, project: &str) -> Result<Value> {
    let mut stmt = db
        .prepare(
            "SELECT a.id,a.username,CASE WHEN a.owner=1 THEN ?
                WHEN m.temp_role IS NOT NULL AND m.temp_until>? THEN m.temp_role
                ELSE m.role END
             FROM acct.accounts a
             LEFT JOIN acct.memberships m ON m.account_id=a.id AND m.project=?
             WHERE a.disabled=0 AND (a.owner=1 OR m.account_id IS NOT NULL)
             ORDER BY a.owner DESC,a.username COLLATE NOCASE",
        )
        .map_err(sql)?;
    let rows = stmt
        .query_map(params![crate::rbac::OWNER, now(), project], |row| {
            Ok(json!({
                "id": row.get::<_, String>(0)?,
                "username": row.get::<_, String>(1)?,
                "role": row.get::<_, String>(2)?,
            }))
        })
        .map_err(sql)?
        .collect::<rusqlite::Result<Vec<_>>>()
        .map_err(sql)?;
    Ok(json!(rows))
}

pub fn inbox(db: &Connection, project: &str, account_id: &str) -> Result<Value> {
    let mut stmt = db
        .prepare(
            "SELECT id,defect_id,title,created_at FROM acct.notifications
             WHERE project=? AND account_id=? AND dismissed_at IS NULL
             ORDER BY id DESC LIMIT 100",
        )
        .map_err(sql)?;
    let rows = stmt
        .query_map(params![project, account_id], |row| {
            Ok(json!({
                "id": row.get::<_, i64>(0)?,
                "defectId": row.get::<_, i64>(1)?,
                "title": row.get::<_, String>(2)?,
                "createdAt": row.get::<_, String>(3)?,
            }))
        })
        .map_err(sql)?
        .collect::<rusqlite::Result<Vec<_>>>()
        .map_err(sql)?;
    Ok(json!(rows))
}

pub fn notify_assignment(
    db: &Connection,
    project: &str,
    account_id: &str,
    defect_id: usize,
    job: i64,
    title: &str,
    created_at: &str,
) -> Result<()> {
    db.execute(
        "INSERT OR IGNORE INTO acct.notifications
         (project,account_id,kind,defect_id,job,title,created_at)
         VALUES(?,?,'defect-assigned',?,?,?,?)",
        params![project, account_id, defect_id as i64, job, title, created_at],
    )
    .map_err(sql)?;
    Ok(())
}

pub fn dismiss_notification(
    db: &Connection,
    project: &str,
    account_id: &str,
    id: i64,
    at: &str,
) -> Result<()> {
    db.execute(
        "UPDATE acct.notifications SET dismissed_at=?
         WHERE id=? AND project=? AND account_id=? AND dismissed_at IS NULL",
        params![at, id, project, account_id],
    )
    .map_err(sql)?;
    Ok(())
}

pub fn change_password(
    db: &mut Connection,
    account_id: &str,
    current: &str,
    replacement: &str,
) -> Result<Account> {
    let (account, hash): (Account, String) = db
        .query_row(
            "SELECT id,username,role,owner,version,hash FROM acct.accounts WHERE id=? AND disabled=0",
            [account_id],
            |r| Ok((row_account(r)?, r.get(5)?)),
        )
        .map_err(|_| "Sign in again")?;
    Argon2::default()
        .verify_password(
            current.as_bytes(),
            &PasswordHash::new(&hash).map_err(|_| "Invalid account")?,
        )
        .map_err(|_| "Incorrect current password")?;
    if current == replacement {
        return Err("Choose a different password".into());
    }
    valid_password(replacement)?;
    let hash = hashed(replacement)?;
    let tx = db
        .transaction_with_behavior(TransactionBehavior::Immediate)
        .map_err(sql)?;
    if tx
        .execute(
            "UPDATE acct.accounts SET hash=?,version=version+1,updated=? WHERE id=?",
            params![hash, now(), account.id],
        )
        .map_err(sql)?
        != 1
    {
        return Err("Sign in again".into());
    }
    audit(
        &tx,
        None,
        Some(&account.id),
        Some(&account.username),
        "change_password",
        "desktop",
        true,
        "",
        "",
    )?;
    tx.commit().map_err(sql)?;
    Ok(Account {
        version: account.version + 1,
        ..account
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn store() -> Connection {
        open(&std::env::temp_dir().join(format!("probem-accounts-test-{}", uuid::Uuid::new_v4())))
            .unwrap()
    }

    #[test]
    fn owner_enrollment_is_explicit_and_rolls_back_on_collision() {
        let mut db = store();
        add_account(&mut db, "P1", "lead-one", "legacy-lead-pass", "lead").unwrap();
        assert!(enroll_owner(&mut db, "lead-one", "owner-password").is_err());
        assert!(!owner_exists(&db).unwrap());
        let owner = enroll_owner(&mut db, "syarif", "owner-password").unwrap();
        assert!(owner.owner);
        assert!(enroll_owner(&mut db, "other", "owner-password").is_err());
        assert_eq!(
            role_for(&db, &owner.id, "any-project")
                .unwrap()
                .unwrap()
                .role,
            "owner"
        );
    }

    #[test]
    fn one_role_per_member_and_last_permanent_lead_is_protected() {
        let mut db = store();
        add_account(&mut db, "P1", "lead", "lead-password", "lead").unwrap();
        let dev = add_account(&mut db, "P1", "dev", "dev-password", "developer").unwrap();
        let lead = find_account(&db, "lead").unwrap().unwrap();
        assert!(remove_member(&mut db, "P1", &lead.id).is_err());
        assert!(set_role(&mut db, "P1", &lead.id, "tester").is_err());
        assert_eq!(role_for(&db, &lead.id, "P1").unwrap().unwrap().role, "lead");
        assert_eq!(
            role_for(&db, &dev.id, "P1").unwrap().unwrap().role,
            "developer"
        );
        assert!(role_for(&db, &dev.id, "P2").unwrap().is_none());
        let until = delegate_lead(&mut db, "P1", &dev.id, 30).unwrap();
        assert!(until > now() + 1700);
        let temp = role_for(&db, &dev.id, "P1").unwrap().unwrap();
        assert_eq!(temp.role, "lead");
        assert!(temp.temporary);
        // A temporary lead is still not a permanent lead.
        assert!(remove_member(&mut db, "P1", &lead.id).is_err());
        clear_delegation(&mut db, "P1", &dev.id).unwrap();
        assert_eq!(
            role_for(&db, &dev.id, "P1").unwrap().unwrap().role,
            "developer"
        );
        add_account(&mut db, "P1", "lead-two", "lead-two-pass", "lead").unwrap();
        remove_member(&mut db, "P1", &lead.id).unwrap();
    }

    #[test]
    fn account_names_collide_globally_but_memberships_are_project_scoped() {
        let mut db = store();
        add_account(&mut db, "P1", "Rani", "rani-password", "tester").unwrap();
        assert!(add_account(&mut db, "P2", "rani", "other-password", "viewer").is_err());
        let rani = find_account(&db, "rani").unwrap().unwrap();
        assert_eq!(
            role_for(&db, &rani.id, "P1").unwrap().unwrap().role,
            "tester"
        );
        assert!(role_for(&db, &rani.id, "P2").unwrap().is_none());
        assert!(add_membership(&mut db, "P2", "rani", Some("viewer")).is_err());
        add_membership(&mut db, "P2", "rani", Some("tester")).unwrap();
        assert_eq!(
            role_for(&db, &rani.id, "P2").unwrap().unwrap().role,
            "tester"
        );
        set_role(&mut db, "P2", &rani.id, "viewer").unwrap();
        assert_eq!(
            role_for(&db, &rani.id, "P1").unwrap().unwrap().role,
            "viewer"
        );
        assert!(!project_team(&db, "P3").unwrap());
        ensure_project(&db, "P3", true).unwrap();
        assert!(project_team(&db, "P3").unwrap());
    }

    #[test]
    fn expired_delegation_and_password_rotation_revoke_access() {
        let mut db = store();
        let member = add_account(&mut db, "P1", "temp", "temp-password", "tester").unwrap();
        delegate_lead(&mut db, "P1", &member.id, 1).unwrap();
        db.execute("UPDATE acct.memberships SET temp_until=unixepoch()-1", [])
            .unwrap();
        assert_eq!(
            role_for(&db, &member.id, "P1").unwrap().unwrap().role,
            "tester"
        );
        change_password(&mut db, &member.id, "temp-password", "new-temp-pass").unwrap();
        assert!(authenticate(&db, "temp", "temp-password").is_err());
        assert_eq!(
            authenticate(&db, "temp", "new-temp-pass").unwrap().id,
            member.id
        );
    }

    #[test]
    fn legacy_import_keeps_hashes_and_reports_collisions() {
        let mut db = store();
        add_account(&mut db, "P1", "rani", "rani-password", "tester").unwrap();
        let hash = hashed("legacy-password").unwrap();
        assert!(import_legacy(&mut db, "P2", "rani", &hash, "viewer").is_err());
        let imported = import_legacy(&mut db, "P2", "legacy", &hash, "developer").unwrap();
        assert_eq!(imported.role, "developer");
        assert_eq!(
            authenticate(&db, "legacy", "legacy-password").unwrap().id,
            imported.id
        );
    }
}
