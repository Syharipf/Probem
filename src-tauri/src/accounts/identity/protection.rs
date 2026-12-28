use super::*;
use base64::{engine::general_purpose::STANDARD, Engine};
use ring::{
    aead::{self, Aad, LessSafeKey, Nonce},
    rand::{SecureRandom, SystemRandom},
};

const KEY_ERROR: &str = "Unlock or restore the device keyring for social sign-in.";
const INVALID: &str = "Could not verify protected sign-in records.";
const PREFIX: &str = "v1:";

pub(crate) struct Protection(LessSafeKey);

fn device_key(slot: &str, create: bool) -> Result<Vec<u8>> {
    let entry = keyring::Entry::new("Probem provider identities", slot).map_err(|_| KEY_ERROR)?;
    if create {
        let mut bytes = [0u8; 32];
        SystemRandom::new()
            .fill(&mut bytes)
            .map_err(|_| KEY_ERROR)?;
        entry.set_secret(&bytes).map_err(|_| KEY_ERROR)?;
        if entry.get_secret().map_err(|_| KEY_ERROR)? != bytes {
            return Err(KEY_ERROR.into());
        }
        Ok(bytes.to_vec())
    } else {
        entry.get_secret().map_err(|_| KEY_ERROR.into())
    }
}

impl Protection {
    pub(crate) fn unlock(db: &mut Connection) -> Result<Self> {
        Self::load(db, device_key)
    }

    pub(super) fn load(
        db: &mut Connection,
        key: impl FnOnce(&str, bool) -> Result<Vec<u8>>,
    ) -> Result<Self> {
        // Serialize first use across desktop processes. Never replace an existing key.
        let tx = db
            .transaction_with_behavior(TransactionBehavior::Immediate)
            .map_err(sql)?;
        let slot: Option<String> = tx
            .query_row(
                "SELECT value FROM acct.meta WHERE key='provider_key_v1'",
                [],
                |r| r.get(0),
            )
            .optional()
            .map_err(sql)?;
        let create = slot.is_none();
        let slot = slot.unwrap_or_else(|| uuid::Uuid::new_v4().to_string());
        if create
            && tx
                .query_row(
                    "SELECT EXISTS(SELECT 1 FROM acct.social_identities WHERE instr(subject,':')>0)
            OR EXISTS(SELECT 1 FROM acct.meta WHERE key='provider_proof_v1')",
                    [],
                    |r| r.get::<_, bool>(0),
                )
                .map_err(sql)?
        {
            return Err(INVALID.into());
        }
        let bytes = key(&slot, create)?;
        let cipher = Self(LessSafeKey::new(
            aead::UnboundKey::new(&aead::AES_256_GCM, &bytes).map_err(|_| KEY_ERROR)?,
        ));
        if create {
            let mut stmt = tx
                .prepare("SELECT provider,account_id,subject FROM acct.social_identities")
                .map_err(sql)?;
            let legacy = stmt
                .query_map([], |row| {
                    Ok((
                        row.get::<_, String>(0)?,
                        row.get::<_, String>(1)?,
                        row.get::<_, String>(2)?,
                    ))
                })
                .map_err(sql)?
                .collect::<rusqlite::Result<Vec<_>>>()
                .map_err(sql)?;
            for (provider, id, subject) in legacy {
                let encrypted = cipher.seal(&provider, &id, &subject)?;
                tx.execute(
                    "UPDATE acct.social_identities SET subject=? WHERE provider=? AND account_id=?",
                    params![encrypted, provider, id],
                )
                .map_err(sql)?;
            }
            tx.execute(
                "INSERT INTO acct.meta(key,value) VALUES('provider_key_v1',?)",
                [&slot],
            )
            .map_err(sql)?;
            let proof = cipher.seal("key", &slot, "provider_key_v1")?;
            tx.execute(
                "INSERT INTO acct.meta(key,value) VALUES('provider_proof_v1',?)",
                [proof],
            )
            .map_err(sql)?;
        } else {
            let proof: String = tx
                .query_row(
                    "SELECT value FROM acct.meta WHERE key='provider_proof_v1'",
                    [],
                    |r| r.get(0),
                )
                .map_err(sql)?;
            if !cipher.matches("key", &slot, &proof, "provider_key_v1")? {
                return Err(KEY_ERROR.into());
            }
        }
        tx.commit().map_err(sql)?;
        Ok(cipher)
    }

    pub(super) fn seal(&self, provider: &str, id: &str, subject: &str) -> Result<String> {
        let mut nonce = [0; 12];
        SystemRandom::new()
            .fill(&mut nonce)
            .map_err(|_| KEY_ERROR)?;
        let mut body = subject.as_bytes().to_vec();
        self.0
            .seal_in_place_append_tag(
                Nonce::assume_unique_for_key(nonce),
                Aad::from(format!("{provider}:{id}")),
                &mut body,
            )
            .map_err(|_| INVALID)?;
        Ok(format!(
            "{PREFIX}{}",
            STANDARD.encode([nonce.as_slice(), &body].concat())
        ))
    }

    pub(super) fn matches(
        &self,
        provider: &str,
        id: &str,
        stored: &str,
        subject: &str,
    ) -> Result<bool> {
        let mut bytes = STANDARD
            .decode(stored.strip_prefix(PREFIX).ok_or(INVALID)?)
            .map_err(|_| INVALID)?;
        let (nonce, body) = bytes.split_at_mut_checked(12).ok_or(INVALID)?;
        let plain = self
            .0
            .open_in_place(
                Nonce::try_assume_unique_for_key(nonce).map_err(|_| INVALID)?,
                Aad::from(format!("{provider}:{id}")),
                body,
            )
            .map_err(|_| INVALID)?;
        Ok(plain == subject.as_bytes())
    }
}

#[test]
fn legacy_migration_authenticates_links_and_preserves_disabled_claims() {
    let root = tempfile::tempdir().unwrap();
    let mut db = open(root.path()).unwrap();
    let account = new_account(&db, "legacy", "").unwrap();
    let subject = "legacy_19486125475";
    db.execute(
        "INSERT INTO acct.social_identities VALUES('google',?,?)",
        params![subject, account.id],
    )
    .unwrap();
    assert!(Protection::load(&mut db, |_, _| Err(KEY_ERROR.into())).is_err());
    let key = Protection::load(&mut db, |_, create| {
        assert!(create);
        Ok(vec![3; 32])
    })
    .unwrap();
    let stored: String = db
        .query_row("SELECT subject FROM acct.social_identities", [], |r| {
            r.get(0)
        })
        .unwrap();
    assert!(!stored.contains(subject));
    assert!(key
        .matches("github", &account.id, &stored, subject)
        .is_err());
    assert!(key.matches("google", "other", &stored, subject).is_err());
    assert_ne!(key.seal("google", &account.id, subject).unwrap(), stored);
    drop(db);
    let mut db = open(root.path()).unwrap();
    assert!(Protection::load(&mut db, |_, create| {
        assert!(!create);
        Err(KEY_ERROR.into())
    })
    .is_err());
    assert!(Protection::load(&mut db, |_, _| Ok(vec![9; 32])).is_err());
    let key = Protection::load(&mut db, |_, _| Ok(vec![3; 32])).unwrap();
    assert_eq!(
        linked_account(&db, &key, "google", subject).unwrap(),
        Some(account)
    );
    db.execute("UPDATE acct.accounts SET disabled=1", [])
        .unwrap();
    assert!(linked_account(&db, &key, "google", subject)
        .unwrap()
        .is_none());
    assert!(register_social(&mut db, &key, "other", "google", subject).is_err());
    assert!(find_account(&db, "other").unwrap().is_none());
    let mut altered = STANDARD
        .decode(stored.strip_prefix(PREFIX).unwrap())
        .unwrap();
    altered[12] ^= 1;
    db.execute(
        "UPDATE acct.social_identities SET subject=?",
        [format!("{PREFIX}{}", STANDARD.encode(altered))],
    )
    .unwrap();
    assert!(linked_account(&db, &key, "google", subject).is_err());
    db.execute("DELETE FROM acct.meta WHERE key='provider_key_v1'", [])
        .unwrap();
    assert!(Protection::load(&mut db, |_, _| panic!("must not replace a lost key")).is_err());
}

#[test]
#[ignore = "requires a desktop keyring session"]
fn native_provider_keyring_roundtrip() {
    struct Cleanup(Option<keyring::Entry>);
    impl Drop for Cleanup {
        fn drop(&mut self) {
            if let Some(entry) = self.0.take() {
                let _ = entry.delete_credential();
            }
        }
    }
    let root = tempfile::tempdir().unwrap();
    let mut db = open(root.path()).unwrap();
    let mut cleanup = Cleanup(None);
    let key = Protection::load(&mut db, |slot, create| {
        assert!(create);
        cleanup.0 = Some(keyring::Entry::new("Probem provider identities", slot).unwrap());
        device_key(slot, create)
    })
    .unwrap();
    let account = register_social(&mut db, &key, "fixture", "github", "174500001").unwrap();
    let key = Protection::unlock(&mut db).unwrap();
    assert_eq!(
        linked_account(&db, &key, "github", "174500001").unwrap(),
        Some(account)
    );
    cleanup.0.as_ref().unwrap().delete_credential().unwrap();
    cleanup.0 = None;
    assert!(Protection::unlock(&mut db).is_err());
}
