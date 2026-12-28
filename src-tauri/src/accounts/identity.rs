use super::*;

pub(super) fn initialize(db: &Connection) -> Result<()> {
    let exists: bool = db
        .query_row(
            "SELECT COUNT(*)=2 FROM acct.sqlite_schema
             WHERE type='table' AND name IN ('login_emails','social_identities')",
            [],
            |row| row.get(0),
        )
        .map_err(sql)?;
    if !exists {
        db.execute_batch(
            "CREATE TABLE IF NOT EXISTS acct.login_emails(
                email TEXT PRIMARY KEY COLLATE NOCASE,
                account_id TEXT NOT NULL UNIQUE REFERENCES accounts(id) ON DELETE CASCADE
             );
             CREATE TABLE IF NOT EXISTS acct.social_identities(
                provider TEXT NOT NULL CHECK(provider IN ('google','github')),
                subject TEXT NOT NULL,
                account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
                PRIMARY KEY(provider, subject),
                UNIQUE(account_id, provider)
             );",
        )
        .map_err(sql)?;
    }
    Ok(())
}

pub(crate) fn email(value: &str) -> Result<String> {
    let normalized = value.trim().to_ascii_lowercase();
    let (local, domain) = normalized.split_once('@').ok_or("Enter an email address")?;
    if local.is_empty()
        || local.len() > 64
        || domain.len() > 253
        || !domain.contains('.')
        || normalized.len() > 254
        || !local
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b".!#$%&'*+-/=?^`_{|}~".contains(&b))
        || !domain.split('.').all(|label| {
            !label.is_empty()
                && label.len() <= 63
                && !label.starts_with('-')
                && !label.ends_with('-')
                && label
                    .bytes()
                    .all(|b| b.is_ascii_alphanumeric() || b == b'-')
        })
    {
        return Err("Enter a valid email address".into());
    }
    Ok(normalized)
}

pub(crate) fn username_for_email(db: &Connection, email: &str) -> Result<Option<String>> {
    db.query_row(
        "SELECT a.username FROM acct.login_emails e
         JOIN acct.accounts a ON a.id=e.account_id
         WHERE e.email=? AND a.disabled=0",
        [email],
        |row| row.get(0),
    )
    .optional()
    .map_err(sql)
}

fn new_account(tx: &Connection, name: &str, hash: &str) -> Result<Account> {
    let name = username(&json!({"username":name}))?;
    if matches!(name.as_str(), "lead" | "tester" | "personal") {
        return Err("Choose a different username".into());
    }
    let account = Account {
        id: uuid::Uuid::new_v4().simple().to_string(),
        username: name,
        role: "viewer".into(),
        owner: false,
        version: 1,
    };
    let inserted = tx
        .execute(
            "INSERT INTO acct.accounts(id,username,hash,role,created,updated)
         VALUES(?,?,?,'viewer',?,?) ON CONFLICT(username) DO NOTHING",
            params![account.id, account.username, hash, now(), now()],
        )
        .map_err(sql)?;
    if inserted == 0 {
        return Err("Username already in use. Sign in or choose a different username".into());
    }
    Ok(account)
}

pub(crate) fn register_password(
    db: &mut Connection,
    name: &str,
    email_value: &str,
    pass: &str,
) -> Result<Account> {
    let address = email(email_value)?;
    valid_password(pass)?;
    let hash = hashed(pass)?;
    let tx = db
        .transaction_with_behavior(TransactionBehavior::Immediate)
        .map_err(sql)?;
    let account = new_account(&tx, name, &hash)?;
    if tx.execute(
        "INSERT INTO acct.login_emails(email,account_id) VALUES(?,?) ON CONFLICT(email) DO NOTHING",
        params![address, account.id],
    ).map_err(sql)? == 0 {
        return Err("Email address already in use. Sign in with your existing account".into());
    }
    audit(
        &tx,
        None,
        Some(&account.id),
        Some(&account.username),
        "signup",
        "desktop",
        true,
        "",
        "",
    )?;
    tx.commit().map_err(sql)?;
    Ok(account)
}

pub(crate) fn linked_account(
    db: &Connection,
    provider: &str,
    subject: &str,
) -> Result<Option<Account>> {
    db.query_row(
        "SELECT a.id,a.username,a.role,a.owner,a.version FROM acct.social_identities i
         JOIN acct.accounts a ON a.id=i.account_id
         WHERE i.provider=? AND i.subject=? AND a.disabled=0",
        params![provider, subject],
        row_account,
    )
    .optional()
    .map_err(sql)
}

pub(crate) fn links(db: &Connection, account: &Account) -> Result<Vec<String>> {
    let mut stmt = db
        .prepare("SELECT provider FROM acct.social_identities WHERE account_id=? ORDER BY provider")
        .map_err(sql)?;
    let rows = stmt
        .query_map([&account.id], |row| row.get(0))
        .map_err(sql)?;
    rows.collect::<rusqlite::Result<Vec<_>>>().map_err(sql)
}

pub(crate) fn link(
    tx: &Connection,
    account: &Account,
    provider: &str,
    subject: &str,
) -> Result<()> {
    let inserted = tx
        .execute(
            "INSERT INTO acct.social_identities(provider,subject,account_id) VALUES(?,?,?)
         ON CONFLICT DO NOTHING",
            params![provider, subject, account.id],
        )
        .map_err(sql)?;
    if inserted == 0 {
        if linked_account(tx, provider, subject)?.is_some_and(|linked| linked.id == account.id) {
            return Ok(());
        }
        return Err(
            "This sign-in method is already linked. Sign in with your existing account".into(),
        );
    }
    audit(
        tx,
        None,
        Some(&account.id),
        Some(&account.username),
        "link_identity",
        "desktop",
        true,
        "",
        provider,
    )
}

pub(crate) fn register_social(
    db: &mut Connection,
    name: &str,
    provider: &str,
    subject: &str,
) -> Result<Account> {
    let tx = db
        .transaction_with_behavior(TransactionBehavior::Immediate)
        .map_err(sql)?;
    // An OAuth-only account has no password hash or email sign-in alias.
    let account = new_account(&tx, name, "")?;
    link(&tx, &account, provider, subject)?;
    audit(
        &tx,
        None,
        Some(&account.id),
        Some(&account.username),
        "signup",
        "desktop",
        true,
        "",
        provider,
    )?;
    tx.commit().map_err(sql)?;
    Ok(account)
}

#[test]
fn registration_grants_no_membership_and_checks_email_uniqueness() {
    let root = tempfile::tempdir().unwrap();
    let mut db = open(root.path()).unwrap();
    let account = register_password(
        &mut db,
        "member",
        " Member+qa@Example.COM ",
        "example-password",
    )
    .unwrap();
    assert_eq!(
        username_for_email(&db, "member+qa@example.com")
            .unwrap()
            .as_deref(),
        Some("member")
    );
    assert_eq!(
        authenticate(&db, "member", "example-password").unwrap(),
        account
    );
    assert!(membership(&db, &account, "P1").unwrap().is_none());
    assert!(register_password(
        &mut db,
        "duplicate",
        "member+QA@example.com",
        "example-password"
    )
    .is_err());
    assert!(find_account(&db, "duplicate").unwrap().is_none());
}

#[test]
fn provider_identity_can_only_be_linked_once_without_granting_membership() {
    let root = tempfile::tempdir().unwrap();
    let mut db = open(root.path()).unwrap();
    let account = register_social(&mut db, "member", "github", "42").unwrap();
    assert_eq!(
        linked_account(&db, "github", "42").unwrap().unwrap(),
        account
    );
    assert!(membership(&db, &account, "P1").unwrap().is_none());
    assert!(linked_account(&db, "google", "42").unwrap().is_none());
    assert!(register_social(&mut db, "duplicate", "github", "42").is_err());
    assert!(find_account(&db, "duplicate").unwrap().is_none());
}
