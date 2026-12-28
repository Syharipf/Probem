//! One-time enrollment by the operator who controls the installation files.
use super::*;
use rusqlite::OpenFlags;
use std::ffi::OsString;

const USAGE: &str =
    "Usage: probem enroll-owner --project-id <registered project id> --username <legacy lead username>";

fn parsed(mut args: impl Iterator<Item = OsString>) -> Result<(String, String)> {
    let mut project = None;
    let mut user = None;
    while let Some(flag) = args.next() {
        let value = args
            .next()
            .and_then(|value| value.into_string().ok())
            .ok_or(USAGE)?;
        match flag.to_str() {
            Some("--project-id") if project.is_none() => project = Some(value),
            Some("--username") if user.is_none() => user = Some(value),
            _ => return Err(USAGE.into()),
        }
    }
    Ok((project.ok_or(USAGE)?, user.ok_or(USAGE)?))
}

pub fn run(args: impl Iterator<Item = OsString>) -> Result<()> {
    let (project, name) = parsed(args)?;
    import(&installation_root()?, &project, &name)?;
    println!("Installation owner enrolled.");
    Ok(())
}

fn import(root: &Path, project: &str, name: &str) -> Result<Account> {
    let name = username(&json!({"username":name}))?;
    let catalog = crate::projects::catalog(root)?;
    if !crate::projects::valid_id(project) {
        return Err("Invalid registered project ID".into());
    }
    let folder: Option<String> = catalog
        .query_row("SELECT folder FROM projects WHERE id=?", [project], |row| {
            row.get(0)
        })
        .map_err(|_| "Choose a registered project in this installation")?;
    let (directory, identity) = if let Some(folder) = folder {
        let folder = Path::new(&folder);
        if folder.canonicalize().as_deref().ok() != Some(folder) {
            return Err("Open the registered project at its original location".into());
        }
        let identity: String = catalog
            .query_row(
                "SELECT identity FROM portable_links WHERE project=?",
                [project],
                |row| row.get(0),
            )
            .map_err(|_| "Open the registered workspace in Probem before enrollment")?;
        let directory = folder.join(".probem");
        if crate::portable::portable_id(&directory)? != identity {
            return Err("The registered project identity changed".into());
        }
        (directory, identity)
    } else {
        (root.join(project), project.to_owned())
    };
    let source = Connection::open_with_flags(
        directory.join("workspace.sqlite"),
        OpenFlags::SQLITE_OPEN_READ_ONLY | OpenFlags::SQLITE_OPEN_NOFOLLOW,
    )
    .map_err(|_| "Cannot open the registered project")?;
    guard(&source)?;
    let legacy: Option<String> = source
        .query_row(
            "SELECT hash FROM users WHERE role=? COLLATE NOCASE",
            [format!("lead:{name}")],
            |row| row.get(0),
        )
        .optional()
        .map_err(sql)?;
    let mut db = open(root)?;
    let tx = db
        .transaction_with_behavior(TransactionBehavior::Immediate)
        .map_err(sql)?;
    let existing = find_account(&tx, &name)?;
    if let Some(owner) = existing.as_ref().filter(|account| account.owner) {
        return Ok(owner.clone());
    }
    if owner_exists(&tx)? {
        return Err("An installation owner is already enrolled".into());
    }
    let id = if let Some(account) = existing {
        let origin: Option<String> = tx
            .query_row(
                "SELECT value FROM acct.meta WHERE key=?",
                [format!("legacy:{}", account.id)],
                |row| row.get(0),
            )
            .optional()
            .map_err(sql)?;
        if origin.as_deref() != Some(identity.as_str())
            || account.role != "lead"
            || !membership(&tx, &account, &identity)?
                .is_some_and(|member| !member.temporary && member.role == "lead")
        {
            return Err(
                "The existing username does not belong to this project's permanent legacy QA Lead"
                    .into(),
            );
        }
        tx.execute(
            "UPDATE acct.accounts SET owner=1,version=version+1,updated=? WHERE id=?",
            params![now(), account.id],
        )
        .map_err(sql)?;
        account.id
    } else {
        let hash = legacy.ok_or("No matching named legacy QA Lead in the registered project")?;
        if PasswordHash::new(&hash).is_err() {
            return Err("The legacy QA Lead credential is invalid".into());
        }
        let id = uuid::Uuid::new_v4().simple().to_string();
        tx.execute(
            "INSERT INTO acct.accounts(id,username,hash,role,owner,disabled,version,created,updated)
             VALUES(?,?,?,'lead',1,0,1,?,?)",
            params![id, name, hash, now(), now()],
        ).map_err(sql)?;
        id
    };
    ensure_project(&tx, &identity, true)?;
    audit(
        &tx,
        Some(&identity),
        Some(&id),
        Some(&name),
        "owner_enroll",
        "local_cli",
        true,
        "",
        "Promoted an existing named QA Lead",
    )?;
    let owner = account_by_id(&tx, &id)?.ok_or("Owner enrollment did not complete")?;
    tx.commit().map_err(sql)?;
    Ok(owner)
}

#[test]
fn enrolls_verified_lead_once_and_preserves_password_and_identity() {
    let root = tempfile::tempdir().unwrap();
    let root = root.path();
    crate::projects::seed_test_projects(root);
    let db = crate::workspace::open(root, "P1").unwrap();
    let hash = hashed("test-qa-password").unwrap();
    db.execute(
        "INSERT INTO users VALUES('lead:Syarif',?),('pm:other',?)",
        [&hash, &hash],
    )
    .unwrap();
    assert!(import(root, "P2", "syarif").is_err());
    assert!(import(root, "P1", "other").is_err());
    let owner = import(root, "P1", "syarif").unwrap();
    assert_eq!(owner.id, import(root, "P1", "Syarif").unwrap().id);
    assert_eq!(
        authenticate(&db, "syarif", "test-qa-password").unwrap(),
        owner
    );
    assert_eq!(
        membership(&db, &owner, "P2").unwrap().unwrap().role,
        "owner"
    );
}
