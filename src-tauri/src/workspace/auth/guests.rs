mod passkeys;
use super::*;
use rusqlite::OptionalExtension;
use rusqlite::TransactionBehavior;
use uuid::Uuid;

const INVALID: &str = "Invite or device access expired, used or revoked.";

fn ensure_guest_tables(tx: &rusqlite::Transaction<'_>) -> Result<()> {
    for (table, columns) in [
        ("guest_invites", "id TEXT PRIMARY KEY, role TEXT NOT NULL CHECK(role IN ('tester','developer','viewer','pm')), credential TEXT UNIQUE NOT NULL, expires INTEGER NOT NULL"),
        ("guest_members", "id TEXT PRIMARY KEY, role TEXT NOT NULL CHECK(role IN ('tester','developer','viewer','pm')), credential TEXT UNIQUE NOT NULL, expires INTEGER NOT NULL, name TEXT NOT NULL"),
    ] {
        let definition = tx.query_row("SELECT sql FROM sqlite_master WHERE type='table' AND name=?", [table], |row| row.get::<_,String>(0)).optional().map_err(sql)?;
        if let Some(definition) = definition {
            if definition.contains("'pm'") { continue; }
            let old = format!("{table}_assurance_migration");
            tx.execute_batch(&format!(
                "ALTER TABLE {table} RENAME TO {old};
                 CREATE TABLE {table}({columns});
                 INSERT INTO {table} SELECT * FROM {old};
                 DROP TABLE {old};"
            )).map_err(sql)?;
        } else {
            tx.execute_batch(&format!("CREATE TABLE {table}({columns});")).map_err(sql)?;
        }
    }
    Ok(())
}

fn secret() -> String {
    format!("{}{}", Uuid::new_v4().simple(), Uuid::new_v4().simple())
}

// Binding credentials to the database location prevents reuse on a copied project.
fn fingerprint(db: &Connection, key: &str) -> String {
    digest(&format!(
        "probem-guest-v1\0{}\0{key}",
        db.path().unwrap_or_default()
    ))
}

pub(super) fn authorize_guest(db: &Connection, project: &str, s: &Session) -> Result<String> {
    if project != s.project {
        return Err("Sign in to this project".into());
    }
    db.query_row(
        "SELECT role FROM guest_members WHERE id=? AND credential=? AND (expires=0 OR expires>unixepoch())",
        params![s.account, s.hash],
        |r| r.get(0),
    )
    .map_err(|_| "Sign in to this project".into())
}

// Desktop checks the owner session before calling this function.
pub(crate) fn guest_admin(db: &mut Connection, op: &str, data: &Value) -> Result<Value> {
    let tx = db
        .transaction_with_behavior(TransactionBehavior::Immediate)
        .map_err(sql)?;
    ensure_guest_tables(&tx)?;
    tx.execute_batch("DELETE FROM guest_invites WHERE expires<=unixepoch(); DELETE FROM guest_members WHERE expires>0 AND expires<=unixepoch();").map_err(sql)?;
    let mut response = json!({});
    match op {
        "invite_create" => {
            let role = field(data, "role")?;
            if !matches!(role, "viewer" | "developer" | "tester" | "pm") {
                return Err("Invalid guest role".into());
            }
            let id = Uuid::new_v4().simple().to_string();
            let key = secret();
            tx.execute(
                "INSERT INTO guest_invites VALUES(?,?,?,unixepoch()+86400)",
                params![id, role, fingerprint(&tx, &key)],
            )
            .map_err(sql)?;
            response["urlToken"] = json!(key);
            response["inviteId"] = json!(id);
        }
        "invite_list" => (),
        "invite_revoke" => {
            let id = field(data, "id")?;
            tx.execute("DELETE FROM guest_invites WHERE id=?", [id])
                .map_err(sql)?;
            tx.execute("DELETE FROM guest_members WHERE id=?", [id])
                .map_err(sql)?;
        }
        _ => return Err("Unknown invite operation".into()),
    }
    let mut stmt = tx
        .prepare(
            "SELECT id,role,name,0,expires FROM guest_members
        UNION ALL SELECT id,role,'',1,expires FROM guest_invites ORDER BY 4 DESC,5 DESC",
        )
        .map_err(sql)?;
    response["items"]=Value::Array(stmt.query_map([],|r|Ok(json!({
        "id":r.get::<_,String>(0)?,"role":r.get::<_,String>(1)?,
        "name":r.get::<_,String>(2)?,"pending":r.get::<_,bool>(3)?,"expires":r.get::<_,i64>(4)?
    }))).map_err(sql)?.collect::<rusqlite::Result<_>>().map_err(sql)?);
    drop(stmt);
    tx.commit().map_err(sql)?;
    Ok(response)
}

pub(crate) fn guest_access(
    db: &mut Connection,
    project: &str,
    op: &str,
    token: &str,
    data: &Value,
) -> Result<Value> {
    let tx = db
        .transaction_with_behavior(TransactionBehavior::Immediate)
        .map_err(sql)?;
    if op.starts_with("passkey_") {
        return passkeys::access(tx, project, op, token, data);
    }
    if matches!(op, "guest_profile" | "guest_logout") {
        let s = SESSIONS
            .lock()
            .map_err(|_| "Session unavailable")?
            .get(token)
            .filter(|s| s.guest)
            .cloned()
            .ok_or("Guest access required")?;
        authorize_guest(&tx, project, &s)?;
        if op == "guest_logout" {
            tx.execute(
                "DELETE FROM guest_members WHERE id=? AND expires>0",
                [s.account],
            )
            .map_err(sql)?;
            tx.commit().map_err(sql)?;
            logout(token)?;
            return Ok(Value::Null);
        }
        let name = field(data, "name")?.trim();
        if name.is_empty() || name.chars().count() > 64 || name.chars().any(char::is_control) {
            return Err("Use a name of 1–64 characters".into());
        }
        tx.execute(
            "UPDATE guest_members SET name=? WHERE id=?",
            params![name, s.account],
        )
        .map_err(sql)?;
        tx.commit().map_err(sql)?;
        return Ok(json!({"name":name}));
    }
    let key = match op {
        "join" => data["invite"].as_str(),
        "resume" => data["device"].as_str(),
        _ => None,
    }
    .filter(|s| s.len() == 64 && s.bytes().all(|b| b.is_ascii_hexdigit()))
    .ok_or(INVALID)?;
    let mut hash = fingerprint(&tx, key);

    let mut device = None;
    if op == "join" {
        let (id,role):(String,String)=tx.query_row(
            "DELETE FROM guest_invites WHERE credential=? AND expires>unixepoch() RETURNING id,role",
            [&hash],|r|Ok((r.get(0)?,r.get(1)?))).map_err(|_|INVALID)?;
        let new_key = secret();
        hash = fingerprint(&tx, &new_key);
        if data["remember"] == true {
            device = Some(new_key);
        }

        let name = format!("Guest {}", id.chars().take(6).collect::<String>());
        tx.execute(
            "INSERT INTO guest_members VALUES(?,?,?,unixepoch()+28800,?)",
            params![id, role, hash, name],
        )
        .map_err(sql)?;
    }
    let (id, role, name): (String, String, String) = tx
        .query_row(
            "SELECT id,role,name FROM guest_members WHERE credential=? AND expires>unixepoch()",
            [&hash],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
        )
        .map_err(|_| INVALID)?;
    tx.commit().map_err(sql)?;
    let mut result = issue(project, id, role, name, hash, false)?;
    if let Some(key) = device {
        result["device"] = json!(key);
    }
    Ok(result)
}

fn issue(
    project: &str,
    id: String,
    role: String,
    name: String,
    hash: String,
    passkey: bool,
) -> Result<Value> {
    let token = secret();
    let result = json!({"username":format!("guest-{id}"),"token":token,"role":role,"guest":true,"name":name,"passkey":passkey});
    SESSIONS.lock().map_err(|_| "Session unavailable")?.insert(
        token,
        Session {
            guest: true,
            web: true,
            expires: chrono::Utc::now().timestamp() + crate::accounts::SESSION_SECONDS,
            project: project.into(),
            username: format!("guest-{id}"),
            account: id,
            version: 0,
            selected_role: None,
            hash,
        },
    );
    Ok(result)
}

#[test]
fn single_use_guest() {
    let mut db = Connection::open_in_memory().unwrap();
    assert!(guest_admin(&mut db, "invite_create", &json!({"role":"lead"})).is_err());
    let link = guest_admin(&mut db, "invite_create", &json!({"role":"developer"})).unwrap();
    let join = json!({"invite":link["urlToken"],"role":"lead"});
    let guest = guest_access(&mut db, "project", "join", "", &join).unwrap();
    assert!(guest_access(&mut db, "project", "join", "", &join).is_err());
    let t = guest["token"].as_str().unwrap();
    assert_eq!(authorize(&db, "project", t).unwrap(), "developer");
    assert!(authorize(&db, "other", t).is_err());
    guest_access(
        &mut db,
        "project",
        "guest_profile",
        t,
        &json!({"name":"Syarif"}),
    )
    .unwrap();
    assert!(guest.get("device").is_none());
    // Simulate a pre-passkey credential for a returning guest.
    let legacy = secret();
    let hash = fingerprint(&db, &legacy);
    db.execute("UPDATE guest_members SET credential=?", [hash])
        .unwrap();
    let resume = json!({"device":legacy});
    let next = guest_access(&mut db, "project", "resume", "", &resume).unwrap();
    assert_eq!(next["name"], "Syarif");
    guest_admin(&mut db, "invite_revoke", &link["items"][0]).unwrap();
    assert!(authorize(&db, "project", t).is_err());
    assert!(authorize(&db, "project", next["token"].as_str().unwrap()).is_err());
    assert!(guest_access(&mut db, "project", "resume", "", &resume).is_err());
    let link = guest_admin(&mut db, "invite_create", &json!({"role":"viewer"})).unwrap();
    db.execute("UPDATE guest_invites SET expires=1", [])
        .unwrap();
    assert!(guest_access(
        &mut db,
        "project",
        "join",
        "",
        &json!({"invite":link["urlToken"]})
    )
    .is_err());
}

#[test]
fn expired_invitations_are_removed_and_rejected() {
    let mut db = Connection::open_in_memory().unwrap();
    let link = guest_admin(&mut db, "invite_create", &json!({"role":"viewer"})).unwrap();
    assert_eq!(link["items"].as_array().unwrap().len(), 1);
    assert_eq!(link["items"][0]["pending"], true);
    db.execute("UPDATE guest_invites SET expires=1", []).unwrap();
    let list = guest_admin(&mut db, "invite_list", &json!({})).unwrap();
    assert!(list["items"].as_array().unwrap().is_empty());
    assert!(guest_access(
        &mut db,
        "project",
        "join",
        "",
        &json!({"invite":link["urlToken"]})
    )
    .is_err());
}

#[test]
fn interrupted_guest_setup() {
    let mut db = Connection::open_in_memory().unwrap();
    let mut join = |remember| {
        let link = guest_admin(&mut db, "invite_create", &json!({"role":"viewer"})).unwrap();
        let data = json!({"invite":link["urlToken"],"remember":remember});
        let guest = guest_access(&mut db, "project", "join", "", &data).unwrap();
        assert!(guest_access(&mut db, "project", "join", "", &data).is_err());
        guest
    };
    let first = join(true);
    let other = join(false);
    assert_ne!(first["username"], other["username"]);
    assert!(other.get("device").is_none());
    let resume = json!({"device":first["device"]});
    let next = guest_access(&mut db, "project", "resume", "", &resume).unwrap();
    assert_eq!(next["username"], first["username"]);
    db.execute("UPDATE guest_members SET expires=1", []).unwrap();
    assert!(guest_access(&mut db, "project", "resume", "", &resume).is_err());
}
