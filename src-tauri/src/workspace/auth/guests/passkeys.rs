use super::*;
use std::time::{Duration, Instant};
use webauthn_rs::prelude::{
    DiscoverableAuthentication, Passkey, PasskeyRegistration, PublicKeyCredential, Url,
    WebauthnBuilder,
};

const RP: &str = "probem.syharipf.my.id";
const FAILED: &str = "Passkey verification failed. Check the project and try again.";
enum Ceremony {
    Register(String, PasskeyRegistration),
    Login(DiscoverableAuthentication),
}
struct Pending {
    project: String,
    started: Instant,
    state: Ceremony,
}
static PENDING: LazyLock<Mutex<HashMap<String, Pending>>> = LazyLock::new(Default::default);

fn begin(project: &str, state: Ceremony, options: Value) -> Result<Value> {
    let mut pending = PENDING.lock().map_err(|_| FAILED)?;
    pending.retain(|_, item| item.started.elapsed() < Duration::from_secs(120));
    if pending.len() >= 128 {
        return Err("Too many pending passkey requests".into());
    }
    let id = secret();
    pending.insert(
        id.clone(),
        Pending {
            project: project.into(),
            started: Instant::now(),
            state,
        },
    );
    Ok(json!({"id":id,"publicKey":options["publicKey"]}))
}
fn consume(project: &str, data: &Value) -> Result<Ceremony> {
    let mut pending = PENDING.lock().map_err(|_| FAILED)?;
    let item = pending.remove(field(data, "id")?).ok_or(FAILED)?;
    if item.project != project || item.started.elapsed() >= Duration::from_secs(120) {
        return Err(FAILED.into());
    }
    Ok(item.state)
}

pub(super) fn access(
    tx: rusqlite::Transaction<'_>,
    project: &str,
    op: &str,
    token: &str,
    data: &Value,
) -> Result<Value> {
    let origin = Url::parse(&format!("https://{RP}")).map_err(|_| FAILED)?;
    let web = WebauthnBuilder::new(RP, &origin)
        .map_err(|_| FAILED)?
        .rp_name("Probem")
        .build()
        .map_err(|_| FAILED)?;
    if op == "passkey_login_start" {
        let (options, state) = web
            .start_discoverable_authentication()
            .map_err(|_| FAILED)?;
        return begin(project, Ceremony::Login(state), json!(options));
    }
    if op == "passkey_login_finish" {
        let Ceremony::Login(state) = consume(project, data)? else {
            return Err(FAILED.into());
        };
        let credential: PublicKeyCredential =
            serde_json::from_value(data["credential"].clone()).map_err(|_| FAILED)?;
        let (user, raw_id) = web
            .identify_discoverable_authentication(&credential)
            .map_err(|_| FAILED)?;
        let id = user.simple().to_string();
        let (role,name,hash,stored):(String,String,String,String)=tx.query_row(
            "SELECT m.role,m.name,m.credential,p.body FROM guest_members m JOIN guest_passkeys p ON p.member=m.id WHERE m.id=? AND m.expires=0 AND p.key_id=? AND p.scope=?",
            params![id,raw_id,fingerprint(&tx,&id)],|r|Ok((r.get(0)?,r.get(1)?,r.get(2)?,r.get(3)?))).map_err(|_|FAILED)?;
        let mut key: Passkey = serde_json::from_str(&stored).map_err(|_| FAILED)?;
        let result = web
            .finish_discoverable_authentication_v2(&credential, state, &key)
            .map_err(|_| FAILED)?;
        if !result.user_verified() {
            return Err(FAILED.into());
        }
        if key.update_credential(&result) == Some(true) {
            tx.execute(
                "UPDATE guest_passkeys SET body=? WHERE member=?",
                params![json!(key).to_string(), id],
            )
            .map_err(sql)?;
        }
        tx.commit().map_err(sql)?;
        return issue(project, id, role, name, hash, true);
    }
    let s = SESSIONS
        .lock()
        .map_err(|_| FAILED)?
        .get(token)
        .filter(|s| s.guest)
        .cloned()
        .ok_or(FAILED)?;
    authorize_guest(&tx, project, &s)?;
    let name: String = tx
        .query_row(
            "SELECT name FROM guest_members WHERE id=? AND expires>unixepoch()",
            [&s.account],
            |r| r.get(0),
        )
        .map_err(|_| FAILED)?;
    if op == "passkey_register_start" {
        let uid = Uuid::parse_str(&s.account).map_err(|_| FAILED)?;
        let (options, state) = web
            .start_passkey_registration(
                uid,
                &format!("{} · {}", name, &s.account[..6]),
                &name,
                None,
            )
            .map_err(|_| FAILED)?;
        let mut options = json!(options);
        let selection = &mut options["publicKey"]["authenticatorSelection"];
        selection["residentKey"] = json!("required");
        selection["requireResidentKey"] = json!(true);
        selection["authenticatorAttachment"] = json!("platform");
        return begin(project, Ceremony::Register(digest(token), state), options);
    }
    if op != "passkey_register_finish" {
        return Err(FAILED.into());
    }
    let Ceremony::Register(owner, state) = consume(project, data)? else {
        return Err(FAILED.into());
    };
    if owner != digest(token) {
        return Err(FAILED.into());
    }
    let credential = serde_json::from_value(data["credential"].clone()).map_err(|_| FAILED)?;
    let key = web
        .finish_passkey_registration(&credential, &state)
        .map_err(|_| FAILED)?;
    tx.execute_batch("CREATE TABLE IF NOT EXISTS guest_passkeys(member TEXT PRIMARY KEY,key_id BLOB UNIQUE NOT NULL,scope TEXT NOT NULL,body TEXT NOT NULL);
    CREATE TRIGGER IF NOT EXISTS guest_key_cleanup AFTER DELETE ON guest_members BEGIN DELETE FROM guest_passkeys WHERE member=OLD.id; END;").map_err(sql)?;
    let raw: &[u8] = key.cred_id().as_ref();
    tx.execute(
        "INSERT INTO guest_passkeys VALUES(?,?,?,?)",
        params![
            s.account,
            raw,
            fingerprint(&tx, &s.account),
            json!(key).to_string()
        ],
    )
    .map_err(|_| FAILED)?;
    tx.execute("UPDATE guest_members SET expires=0 WHERE id=?", [s.account])
        .map_err(sql)?;
    tx.commit().map_err(sql)?;
    Ok(json!({"ok":true}))
}

#[test]
fn challenge_is_scoped_and_single_use() {
    let mut db = Connection::open_in_memory().unwrap();
    let request = guest_access(&mut db, "a", "passkey_login_start", "", &json!({})).unwrap();
    assert_eq!(request["publicKey"]["rpId"], RP);
    assert!(consume("b", &request).is_err());
    assert!(consume("a", &request).is_err());
    let request = guest_access(&mut db, "a", "passkey_login_start", "", &json!({})).unwrap();
    assert!(consume("a", &request).is_ok());
    assert!(consume("a", &request).is_err());
    assert!(guest_access(&mut db, "a", "passkey_register_start", "", &json!({})).is_err());
}
