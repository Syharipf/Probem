use super::*;
use std::path::Path;

const LIFETIME: i64 = 30 * 24 * 60 * 60;
const KEYRING_ERROR: &str =
    "The device keyring is unavailable. You can still sign in for this session.";

fn entry(root: &Path) -> Result<keyring::Entry> {
    keyring::Entry::new("Probem desktop sign-in", &digest(&root.to_string_lossy()))
        .map_err(|_| KEYRING_ERROR.into())
}

fn schema(db: &Connection) -> Result<()> {
    db.execute_batch(
        "CREATE TABLE IF NOT EXISTS acct.remembered_signin (
           id INTEGER PRIMARY KEY CHECK(id=1),
           fingerprint TEXT NOT NULL,
           account_id TEXT NOT NULL,
           version INTEGER NOT NULL,
           expires INTEGER NOT NULL
        );",
    )
    .map_err(sql)
}

fn save(db: &Connection, account: &Account, secret: &str, now: i64) -> Result<()> {
    schema(db)?;
    db.execute(
        "INSERT OR REPLACE INTO acct.remembered_signin VALUES(1,?,?,?,?)",
        params![digest(secret), account.id, account.version, now + LIFETIME],
    )
    .map_err(sql)?;
    Ok(())
}

fn account(db: &Connection, secret: &str, now: i64) -> Result<Option<Account>> {
    schema(db)?;
    let record: Option<(String, i64)> = db
        .query_row(
            "SELECT account_id,version FROM acct.remembered_signin WHERE fingerprint=? AND expires>?",
            params![digest(secret), now],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )
        .optional()
        .map_err(sql)?;
    let Some((id, version)) = record else {
        return Ok(None);
    };
    Ok(accounts::account_by_id(db, &id)?.filter(|account| account.version == version))
}

pub(crate) fn remember_login(root: &Path, project: &str, token: &str) -> Result<Value> {
    let db = super::super::open(root, project)?;
    authorize(&db, project, token)?;
    let session = sessions()?
        .get(token)
        .cloned()
        .filter(|session| !session.web && !session.guest)
        .ok_or("Sign in to remember this device")?;
    let account = accounts::account_by_id(&db, session.account.trim_start_matches("g:"))?
        .filter(|account| account.version == session.version)
        .ok_or("Sign in again")?;

    let secret = format!(
        "{}{}",
        uuid::Uuid::new_v4().simple(),
        uuid::Uuid::new_v4().simple()
    );
    let entry = entry(root)?;
    // Persist only a verifier in the installation database. The raw credential
    // is scoped to this application's OS keyring entry and never leaves Rust.
    entry.set_password(&secret).map_err(|_| KEYRING_ERROR)?;
    save(&db, &account, &secret, chrono::Utc::now().timestamp())?;
    Ok(json!(true))
}

pub(crate) fn restore_login(root: &Path, project: &str) -> Result<Value> {
    let mut db = super::super::open(root, project)?;
    schema(&db)?;
    if !db
        .query_row(
            "SELECT EXISTS(SELECT 1 FROM acct.remembered_signin WHERE expires>unixepoch())",
            [],
            |row| row.get::<_, bool>(0),
        )
        .map_err(sql)?
    {
        return Ok(Value::Null);
    }
    let secret = match entry(root)?.get_password() {
        Ok(secret) => secret,
        Err(keyring::Error::NoEntry) => return Ok(Value::Null),
        Err(_) => return Err(KEYRING_ERROR.into()),
    };
    let tx = db
        .transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)
        .map_err(sql)?;
    let Some(account) = account(&tx, &secret, chrono::Utc::now().timestamp())? else {
        return Ok(Value::Null);
    };
    let Some(member) = accounts::membership(&tx, &account, &project_identity(&tx)?)? else {
        return Ok(Value::Null);
    };
    let session = finish_session(&tx, project, account, &member.role)?;
    tx.commit().map_err(sql)?;
    Ok(session)
}

pub(crate) fn clear_saved_login(db: &Connection) -> Result<()> {
    schema(db)?;
    db.execute("DELETE FROM acct.remembered_signin WHERE id=1", [])
        .map_err(sql)?;
    Ok(())
}

pub(crate) fn forget_login(db: &Connection, token: &str) -> Result<()> {
    let session = sessions()?
        .get(token)
        .cloned()
        .filter(|session| !session.web && !session.guest);
    if let Some(session) = session {
        schema(db)?;
        db.execute(
            "DELETE FROM acct.remembered_signin WHERE account_id=?",
            [session.account.trim_start_matches("g:")],
        )
        .map_err(sql)?;
    }
    // Removing the verifier immediately revokes the remembered credential.
    // A locked keyring cannot prevent sign-out.
    Ok(())
}

#[test]
#[ignore = "requires a desktop keyring session"]
fn native_keyring_restores_after_the_in_memory_session_is_gone() {
    let root = tempfile::tempdir().unwrap();
    let root = root.path();
    crate::projects::seed_test_projects(root);
    let mut db = super::super::open(root, "P1").unwrap();
    let personal = json!({"username":"test-member","password":"test-password"});
    accounts::add_account(&mut db, "P1", "test-member", "test-password", "tester").unwrap();
    let initial = login(&mut db, "P1", &personal, false).unwrap();
    let token = initial["token"].as_str().unwrap();
    let keyring = entry(root).unwrap();
    let result = (|| -> Result<()> {
        remember_login(root, "P1", token)?;
        logout(token)?;
        assert!(authorize(&db, "P1", token).is_err());
        let restored = restore_login(root, "P1")?;
        assert_eq!(restored["username"], "test-member");
        let restored_token = restored["token"]
            .as_str()
            .ok_or("Missing restored session")?;
        assert_ne!(restored_token, token);
        forget_login(&db, restored_token)?;
        assert_eq!(restore_login(root, "P1")?, Value::Null);
        Ok(())
    })();
    let _ = keyring.delete_credential();
    result.unwrap();
}

#[test]
fn remembered_access_is_time_bounded_and_revocation_survives_restart() {
    let root = tempfile::tempdir().unwrap();
    let mut db = accounts::open(root.path()).unwrap();
    let created =
        accounts::add_account(&mut db, "P1", "test-user", "test-password", "tester").unwrap();
    save(&db, &created, "fixture-secret", 100).unwrap();
    drop(db);

    let db = accounts::open(root.path()).unwrap();
    assert!(account(&db, "other-secret", 101).unwrap().is_none());
    assert!(account(&db, "fixture-secret", 100 + LIFETIME)
        .unwrap()
        .is_none());
    assert_eq!(
        account(&db, "fixture-secret", 101).unwrap().unwrap().id,
        created.id
    );
    db.execute(
        "UPDATE acct.accounts SET version=version+1 WHERE id=?",
        [created.id],
    )
    .unwrap();
    assert!(account(&db, "fixture-secret", 101).unwrap().is_none());
}
