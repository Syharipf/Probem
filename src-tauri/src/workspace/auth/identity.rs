use super::*;
use crate::{
    accounts::identity,
    desktop_oauth::{self, Provider},
};

fn new_username(db: &Connection, input: &Value) -> Result<String> {
    let name = accounts::username(input)?;
    if legacy_hash(db, &name)?.is_some() || accounts::find_account(db, &name)?.is_some() {
        return Err("Username already in use. Sign in or choose a different username".into());
    }
    Ok(name)
}

fn account_actor(db: &Connection, project: &str, token: &str) -> Result<Account> {
    let session = sessions()?
        .get(token)
        .filter(|session| !session.web && !session.guest)
        .cloned()
        .ok_or("Sign in before connecting a provider")?;
    authorize(db, project, token)?;
    accounts::account_by_id(db, session.account.trim_start_matches("g:"))?
        .filter(|account| account.version == session.version)
        .ok_or_else(|| "Sign in before connecting a provider".into())
}

pub(crate) async fn identity_command(
    db: &mut Connection,
    project: &str,
    token: &str,
    op: &str,
    input: &Value,
) -> Result<Value> {
    match op {
        "identity_status" => Ok(desktop_oauth::status()),
        "identity_signup" => {
            let name = new_username(db, input)?;
            let email = field(input, "email")?;
            let password = field(input, "password")?;
            let account = identity::register_password(db, &name, email, password)?;
            Ok(json!({"registered":true, "username":account.username}))
        }
        "identity_login" => {
            let provider = Provider::parse(field(input, "provider")?)?;
            let name = if input["signup"] == true {
                Some(new_username(db, input)?)
            } else {
                None
            };
            let subject = provider.subject().await?;
            let provider = provider.name();
            let key = identity::Protection::unlock(db)?;
            if let Some(name) = name {
                // Check the legacy records again after the browser completes.
                if legacy_hash(db, &name)?.is_some() {
                    return Err(
                        "Username already in use. Sign in or choose a different username".into(),
                    );
                }
                let account = identity::register_social(db, &key, &name, provider, &subject)?;
                return Ok(json!({"registered":true, "username":account.username}));
            }
            let tx = db
                .transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)
                .map_err(sql)?;
            let account = identity::linked_account(&tx, &key, provider, &subject)?
                .ok_or("This provider is not connected to a Probem account. Create an account or connect it from your signed-in profile.")?;
            let identity = authority_project(&tx, project)?;
            let membership = accounts::membership(&tx, &account, &identity)?
                .ok_or("Ask a QA Lead to add your account to this project.")?;
            accounts::audit(
                &tx,
                Some(&identity),
                Some(&account.id),
                Some(&account.username),
                "login",
                "desktop",
                true,
                "",
                provider,
            )?;
            let session = finish_session(&tx, project, account, &membership.role)?;
            tx.commit().map_err(sql)?;
            Ok(session)
        }
        "identity_link" => {
            let provider = Provider::parse(field(input, "provider")?)?;
            let original_actor = account_actor(db, project, token)?;
            let subject = provider.subject().await?;
            let provider = provider.name();
            let key = identity::Protection::unlock(db)?;
            let tx = db
                .transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)
                .map_err(sql)?;
            let actor = account_actor(&tx, project, token)?;
            if actor != original_actor {
                return Err("Your account changed. Start the connection again.".into());
            }
            identity::link(&tx, &key, &actor, provider, &subject)?;
            let providers = identity::links(&tx, &actor)?;
            tx.commit().map_err(sql)?;
            Ok(json!({"providers":providers}))
        }
        "identity_links" => {
            let account = account_actor(db, project, token)?;
            Ok(json!({"providers":identity::links(db, &account)?}))
        }
        _ => Err("Unknown sign-in operation".into()),
    }
}

#[test]
fn registered_email_signs_in_only_after_a_lead_grants_project_access() {
    let root = tempfile::tempdir().unwrap();
    crate::projects::seed_test_projects(root.path());
    let mut db = crate::workspace::open(root.path(), "P1").unwrap();
    let form =
        json!({"username":"new-tester","email":"New@Test.example","password":"test-password-123"});
    let result = tauri::async_runtime::block_on(identity_command(
        &mut db,
        "P1",
        "",
        "identity_signup",
        &form,
    ))
    .unwrap();
    assert_eq!(result, json!({"registered":true,"username":"new-tester"}));
    let credentials = json!({"username":"NEW@test.example","password":"test-password-123"});
    assert!(login(&mut db, "P1", &credentials, false).is_err());
    accounts::add_membership(&mut db, "P1", "new-tester", Some("viewer")).unwrap();
    let session = login(&mut db, "P1", &credentials, false).unwrap();
    assert_eq!(session["username"], "new-tester");
    assert_eq!(session["role"], "viewer");
    assert!(tauri::async_runtime::block_on(identity_command(
        &mut db,
        "P1",
        "",
        "identity_links",
        &Value::Null
    ))
    .is_err());
}
