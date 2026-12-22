mod guests;
use crate::domain::*;
pub(crate) use guests::{guest_access, guest_admin};
use rusqlite::{params, Connection};
use serde_json::{json, Value};

use super::storage::{log, sql};
use argon2::{password_hash::SaltString, Argon2, PasswordHash, PasswordHasher, PasswordVerifier};
use rand_core::OsRng;
use std::{
    collections::HashMap,
    sync::{LazyLock, Mutex},
};
#[derive(Clone)]
struct Session {
    guest: bool,
    project: String,
    account: String,
    hash: String,
}
type Sessions = HashMap<String, Session>;
static SESSIONS: LazyLock<Mutex<Sessions>> = LazyLock::new(Default::default);
pub(crate) fn authorize(db: &Connection, project: &str, token: &str) -> Result<String> {
    if token.is_empty() && super::configured(db)? == false {
        return Ok("personal".into());
    }
    let session = SESSIONS
        .lock()
        .map_err(|_| "Session unavailable")?
        .get(token)
        .cloned();
    if let Some(session) = session {
        if session.guest {
            return guests::authorize_guest(db, project, &session);
        }
        if session.project == project
            && db
                .query_row(
                    "SELECT EXISTS(SELECT 1 FROM users WHERE role=? AND hash=?)",
                    params![session.account, session.hash],
                    |r| r.get::<_, bool>(0),
                )
                .map_err(sql)?
        {
            return Ok(session.account.split(':').next().unwrap().to_owned());
        }
    }
    log(db, "anonymous", "denied", "Invalid project session")?;
    Err("Sign in to this project".into())
}
fn password<'input>(input: &'input Value, key: &str) -> Result<&'input str> {
    input[key]
        .as_str()
        .filter(|value| (10..=256).contains(&value.trim().len()) && value.len() <= 256)
        .ok_or("Use passwords of 10–256 bytes".into())
}
fn hashed(pass: &str) -> Result<String> {
    Argon2::default()
        .hash_password(pass.as_bytes(), &SaltString::generate(&mut OsRng))
        .map_err(|_| "Credential setup failed".to_owned())
        .map(|h| h.to_string())
}

fn username(input: &Value) -> Result<String> {
    let name = field(input, "username")?.to_ascii_lowercase();
    if name.len() > 48
        || !name
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b"._-".contains(&b))
    {
        return Err("Use 1–48 letters, digits, dots, underscores or hyphens".into());
    }
    Ok(name)
}

pub(crate) fn accounts(db: &mut Connection, role: &str, op: &str, input: &Value) -> Result<Value> {
    if role != "lead" {
        return Err("Only the QA lead can manage accounts".into());
    }
    let tx = db.transaction().map_err(sql)?;
    if op != "accounts" {
        let name = username(input)?;
        if matches!(name.as_str(), "lead" | "tester") {
            return Err("Reserved account name".into());
        }
        match op {
            "add_account" => {
                let access = field(input, "role")?;
                if !matches!(access, "tester" | "developer" | "viewer") {
                    return Err("Invalid team role".into());
                }
                let key = format!("{access}:{name}");
                let hash = hashed(password(input, "password")?)?;
                let count=tx.execute("INSERT INTO users(role,hash) SELECT ?,? WHERE NOT EXISTS(SELECT 1 FROM users WHERE substr(role,instr(role,':')+1)=? COLLATE NOCASE)",params![key,hash,name]).map_err(sql)?;
                if count != 1 {
                    return Err("Username already exists".into());
                }
                log(&tx, role, op, &key)?;
            }
            "remove_account" => {
                if tx.execute("DELETE FROM users WHERE role NOT LIKE 'lead:%' AND instr(role,':')>0 AND substr(role,instr(role,':')+1)=? COLLATE NOCASE",[&name]).map_err(sql)?!=1{return Err("Unknown account".into());}
                log(&tx, role, op, &name)?;
            }
            _ => return Err("Unknown account operation".into()),
        }
    }
    let mut list = vec![];
    {
        let mut stmt = tx
            .prepare("SELECT role FROM users ORDER BY role")
            .map_err(sql)?;
        for entry in stmt.query_map([], |r| r.get::<_, String>(0)).map_err(sql)? {
            let key = entry.map_err(sql)?;
            let (access, name) = key.split_once(':').unwrap_or((&key, &key));
            list.push(json!({"username":name,"role":access,"builtin":access=="lead" || !key.contains(':')}));
        }
    }
    tx.commit().map_err(sql)?;
    Ok(json!(list))
}

pub(crate) fn login(
    db: &mut Connection,
    project: &str,
    input: &Value,
    setup: bool,
) -> Result<Value> {
    let pass = password(input, "password")?;
    let (account, hash) = if setup {
        let lead = password(input, "lead")?;
        let role = field(input, "role")?;
        if lead == pass || !matches!(role, "tester" | "lead") {
            return Err("Choose distinct tester and lead passwords".into());
        }
        let lead_hash = hashed(lead)?;
        let tester_hash = hashed(pass)?;
        let tx = db.transaction().map_err(sql)?;
        if super::configured(&tx)? == true {
            return Err("Project already configured".into());
        }
        tx.execute(
            "INSERT INTO users VALUES ('tester',?),('lead',?)",
            params![tester_hash, lead_hash],
        )
        .map_err(sql)?;
        tx.execute_batch("DROP TABLE IF EXISTS mcp_grants")
            .map_err(sql)?;
        log(&tx, "personal", "setup", "Enabled team access")?;
        tx.commit().map_err(sql)?;
        (
            role.to_owned(),
            if role == "lead" {
                lead_hash
            } else {
                tester_hash
            },
        )
    } else {
        let name = if input.get("username").is_some() {
            username(input)?
        } else {
            field(input, "role")?.to_owned()
        };
        let (key, hash): (String, String) = db
            .query_row(
                "SELECT role,hash FROM users WHERE substr(role,instr(role,':')+1)=? COLLATE NOCASE",
                [name],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .map_err(|_| "Invalid login")?;
        if Argon2::default()
            .verify_password(
                pass.as_bytes(),
                &PasswordHash::new(&hash).map_err(|_| "Invalid account")?,
            )
            .is_err()
        {
            log(db, "anonymous", "denied", "Invalid login")?;
            return Err("Invalid login".into());
        }
        (key, hash)
    };
    let (role, name) = account.split_once(':').unwrap_or((&account, &account));
    if !matches!(role, "lead" | "tester" | "developer" | "viewer") {
        return Err("Invalid account".into());
    }
    if !setup && input["personal"] == true {
        if role != "lead" {
            return Err("Only the QA lead can remove project passwords".into());
        }
        let tx = db.transaction().map_err(sql)?;
        if tx
            .execute(
                "DELETE FROM users WHERE role=? AND hash=?",
                params![account, hash],
            )
            .map_err(sql)?
            != 1
        {
            return Err("Sign in again".into());
        }
        tx.execute("DELETE FROM users", []).map_err(sql)?;
        tx.execute_batch("DROP TABLE IF EXISTS mcp_grants; DROP TABLE IF EXISTS guest_passkeys; DROP TABLE IF EXISTS guest_members; DROP TABLE IF EXISTS guest_invites;")
            .map_err(sql)?;
        log(&tx, role, "personal", "Removed project passwords")?;
        tx.commit().map_err(sql)?;
        return Ok(json!({"token":"","role":"personal"}));
    }
    log(db, role, "login", name)?;
    let token = SaltString::generate(&mut OsRng).to_string();
    let result = json!({"token":token,"role":role,"username":name});
    SESSIONS.lock().map_err(|_| "Session unavailable")?.insert(
        token,
        Session {
            guest: false,
            project: project.into(),
            account,
            hash,
        },
    );
    Ok(result)
}

pub(crate) fn change_password(
    db: &mut Connection,
    project: &str,
    token: &str,
    input: &Value,
) -> Result<Value> {
    let session = SESSIONS
        .lock()
        .map_err(|_| "Session unavailable")?
        .get(token)
        .filter(|s| s.project == project)
        .cloned()
        .ok_or("Sign in to this project")?;
    let current = password(input, "currentPassword")?;
    let new = password(input, "password")?;
    Argon2::default()
        .verify_password(
            current.as_bytes(),
            &PasswordHash::new(&session.hash).map_err(|_| "Invalid account")?,
        )
        .map_err(|_| "Incorrect current password")?;
    if current == new {
        return Err("Choose a different password".into());
    }
    let replacement = hashed(new)?;
    let tx = db.transaction().map_err(sql)?;
    // A concurrent reset or removal must invalidate this request too.
    if tx
        .execute(
            "UPDATE users SET hash=? WHERE role=? AND hash=?",
            params![replacement, session.account, session.hash],
        )
        .map_err(sql)?
        != 1
    {
        return Err("Sign in again".into());
    }
    log(&tx, &session.account, "change_password", "")?;
    tx.commit().map_err(sql)?;
    Ok(json!(true))
}

pub(crate) fn logout(token: &str) -> Result<()> {
    SESSIONS
        .lock()
        .map_err(|_| "Session unavailable")?
        .remove(token);
    Ok(())
}

// A copied project database must not carry working MCP credentials with it.
fn grant_fingerprint(db: &Connection, secret: &str) -> Result<String> {
    let path = db
        .path()
        .filter(|p| !p.is_empty())
        .ok_or("MCP requires a local database")?;
    Ok(digest(&format!("probem-mcp-v2\0{path}\0{secret}")))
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
    let tx = db
        .transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)
        .map_err(sql)?;
    let role = authorize(&tx, project, token)?;
    let mut member_expiry = i64::MAX;
    let (account, credential) = if !http && role == "personal" {
        ("personal".to_owned(), String::new())
    } else {
        let sessions = SESSIONS.lock().map_err(|_| "Session unavailable")?;
        let session = sessions
            .get(token)
            .filter(|s| s.project == project)
            .ok_or("Team login required")?;
        let account = if session.guest {
            if !http {
                return Err("Team login required".into());
            }
            member_expiry = tx
                .query_row(
                    "SELECT CASE WHEN expires=0 THEN ? ELSE expires END FROM guest_members WHERE id=?",
                    params![i64::MAX, session.account],
                    |row| row.get(0),
                )
                .map_err(sql)?;
            format!("http:guest:{}", session.account)
        } else if http {
            format!("http:user:{}", session.account)
        } else {
            session.account.clone()
        };
        (account, digest(&session.hash))
    };
    tx.execute(
        "CREATE TABLE IF NOT EXISTS mcp_grants (
        account TEXT PRIMARY KEY, credential TEXT NOT NULL, fingerprint TEXT UNIQUE NOT NULL,
        writable INTEGER NOT NULL, expires INTEGER NOT NULL)",
        [],
    )
    .map_err(sql)?;
    let result = match op {
        "mcp_issue" => {
            let write = input["write"]
                .as_bool()
                .ok_or("Choose an MCP access level")?;
            if write && !matches!(role.as_str(), "personal" | "lead" | "tester" | "developer") {
                return Err(
                    "MCP write access requires Personal, QA Lead, Tester or Developer".into(),
                );
            }
            let minutes = match input.get("durationMinutes") {
                None => 24 * 60,
                Some(value) => value
                    .as_i64()
                    .filter(|m| (1..=365 * 24 * 60).contains(m))
                    .ok_or("Choose a token lifetime between 1 minute and 365 days.")?,
            };
            let mut secret = SaltString::generate(&mut OsRng).to_string();
            let key = if http {
                secret.insert_str(0, if write { "w_" } else { "r_" });
                format!("http:{secret}")
            } else {
                secret.clone()
            };
            let expires: i64 = tx.query_row(
                "INSERT OR REPLACE INTO mcp_grants(account,credential,fingerprint,writable,expires)
                VALUES(?,?,?,?,min(unixepoch()+?,?)) RETURNING expires",
                params![account, credential, grant_fingerprint(&tx, &key)?, write, minutes * 60, member_expiry],
                |row| row.get(0),
            )
            .map_err(sql)?;
            json!({"token":secret,"expiresAt":expires})
        }
        "mcp_revoke" => {
            tx.execute("DELETE FROM mcp_grants WHERE account=?", [&account])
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
    tx.commit().map_err(sql)?;
    Ok(result)
}

pub(crate) fn mcp_access(db: &Connection, token: Option<&str>, write: bool) -> Result<String> {
    let token = token
        .filter(|v| !v.trim().is_empty())
        .ok_or("Set PROBEM_MCP_TOKEN for this project")?;
    let fingerprint = grant_fingerprint(db, token)?;
    let denied = "Invalid, expired, revoked or insufficient MCP grant";
    let http = token.starts_with("http:");
    if !http && super::configured(db)? == false {
        db.query_row("SELECT 1 FROM mcp_grants WHERE account='personal' AND fingerprint=? AND expires>unixepoch() AND writable>=?",params![fingerprint,write],|_|Ok(())).map_err(|_|denied)?;
        return Ok("personal".into());
    }
    let (account, credential): (String, String) = db
        .query_row(
            "SELECT account,credential FROM mcp_grants
             WHERE fingerprint=? AND expires>unixepoch() AND writable>=?",
            params![fingerprint, write],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .map_err(|_| denied)?;
    let (account, hash): (String, String) = if let Some(id) = account.strip_prefix("http:guest:").filter(|_| http) {
        db.query_row(
            "SELECT role,credential FROM guest_members WHERE id=? AND (expires=0 OR expires>unixepoch())",
            [id],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
    } else {
        let user = if http { account.strip_prefix("http:user:").ok_or(denied)? } else { &account };
        db.query_row(
            "SELECT role,hash FROM users WHERE role=?",
            [user],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
    }.map_err(|_| denied)?;
    if digest(&hash) != credential {
        return Err(denied.into());
    }
    match account.split(':').next() {
        Some(role @ ("lead" | "tester" | "developer")) => Ok(role.to_owned()),
        Some("viewer") if !write => Ok("viewer".into()),
        _ => Err(denied.into()),
    }
}

#[test]
fn mcp_token_duration_is_checked_before_rotation() {
    let root = tempfile::tempdir().unwrap();
    crate::projects::seed_test_projects(root.path());
    let mut db = super::open(root.path(), "P1").unwrap();
    for (minutes, seconds) in [(None, 86400), (Some(1), 60), (Some(525600), 31536000)] {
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
        assert!(mcp_access(&db, grant["token"].as_str(), false).is_ok());
    }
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
            "SELECT expires-unixepoch() FROM mcp_grants WHERE account='lead'",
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
