//! Supabase authentication. The webview receives only display data and allowlisted RPC results.
use crate::domain::Result;
use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine};
use rand_core::{OsRng, RngCore};
use reqwest::{redirect::Policy, Client, Url};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::{
    io::{Read, Write},
    net::TcpListener,
    process::Command,
    sync::Mutex,
    time::{Duration, Instant},
};

const LOCAL: &str = "127.0.0.1:42873";
const CALLBACK: &str = "http://127.0.0.1:42873/auth/callback";
const UNAVAILABLE: &str =
    "Configure a Supabase project URL and publishable key when building Probem.";
const NETWORK: &str = "Could not reach the collaboration service.";
const SIGN_IN: &str = "Sign in again.";
struct Session {
    user: Value,
    token: String,
    expires: Instant,
}
static SESSION: Mutex<Option<Session>> = Mutex::new(None);

fn session() -> Result<std::sync::MutexGuard<'static, Option<Session>>> {
    let mut state = SESSION.lock().map_err(|_| SIGN_IN)?;
    if state.as_ref().is_some_and(|s| Instant::now() >= s.expires) {
        *state = None;
    }
    Ok(state)
}

fn valid_origin(origin: &str) -> bool {
    let Some(id) = origin
        .strip_prefix("https://")
        .and_then(|s| s.strip_suffix(".supabase.co"))
    else {
        return false;
    };
    !id.is_empty()
        && id
            .bytes()
            .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-')
}
pub(crate) fn config() -> Result<(&'static str, &'static str)> {
    let url = option_env!("PROBEM_SUPABASE_URL")
        .unwrap_or("")
        .trim_end_matches('/');
    let key = option_env!("PROBEM_SUPABASE_PUBLISHABLE_KEY").unwrap_or("");
    if !valid_origin(url) || !key.starts_with("sb_publishable_") || key.len() < 25 {
        return Err(UNAVAILABLE.into());
    }
    Ok((url, key))
}
pub(crate) fn client() -> Result<Client> {
    Client::builder()
        .https_only(true)
        .redirect(Policy::none())
        .timeout(Duration::from_secs(30))
        .build()
        .map_err(|_| NETWORK.into())
}

#[tauri::command]
pub fn cloud_status() -> Result<Value> {
    Ok(json!({"configured":config().is_ok(),"user":session()?.as_ref().map(|s|&s.user)}))
}

fn callback(request: &str) -> Option<String> {
    let mut first = request.lines().next()?.split_whitespace();
    if first.next()? != "GET" {
        return None;
    }
    let query = first.next()?.strip_prefix("/auth/callback?")?;
    if !request
        .lines()
        .any(|s| s.eq_ignore_ascii_case("host: 127.0.0.1:42873"))
    {
        return None;
    }
    Url::parse(&format!("{CALLBACK}?{query}"))
        .ok()?
        .query_pairs()
        .find(|(k, v)| k == "code" && !v.is_empty())
        .map(|(_, v)| v.into_owned())
}
fn browser(url: Url) -> Result<String> {
    let listener =
        TcpListener::bind(LOCAL).map_err(|_| "Google sign-in port 42873 is already in use.")?;
    listener.set_nonblocking(true).map_err(|_| NETWORK)?;
    #[cfg(target_os = "windows")]
    let mut cmd = {
        let mut c = Command::new("rundll32.exe");
        c.arg("url.dll,FileProtocolHandler");
        c
    };
    #[cfg(target_os = "macos")]
    let mut cmd = Command::new("open");
    #[cfg(not(any(target_os = "windows", target_os = "macos")))]
    let mut cmd = Command::new("xdg-open");
    let mut child = cmd
        .arg(url.as_str())
        .spawn()
        .map_err(|_| "Could not open the browser.")?;
    std::thread::spawn(move || {
        let _ = child.wait();
    });
    let start = Instant::now();
    while start.elapsed() < Duration::from_secs(150) {
        let (mut stream, _) = match listener.accept() {
            Ok(pair) => pair,
            Err(e) if e.kind() == std::io::ErrorKind::WouldBlock => {
                std::thread::sleep(Duration::from_millis(100));
                continue;
            }
            Err(_) => return Err(NETWORK.into()),
        };
        let _ = stream.set_read_timeout(Some(Duration::from_secs(2)));
        let mut buffer = [0; 8192];
        let mut pos = 0;
        while pos < buffer.len() && start.elapsed() < Duration::from_secs(150) {
            match stream.read(&mut buffer[pos..]) {
                Ok(0) | Err(_) => break,
                Ok(n) => pos += n,
            }
            if buffer[..pos].windows(4).any(|w| w == b"\r\n\r\n") {
                break;
            }
        }
        let req = String::from_utf8_lossy(&buffer[..pos]);
        let code = callback(&req);
        let _=stream.write_all(b"HTTP/1.1 200 OK\r\nContent-Type: text/plain\r\nCache-Control: no-store\r\nConnection: close\r\n\r\nReturn to Probem to check your sign-in.");
        if let Some(code) = code {
            return Ok(code);
        }
        if req.starts_with("GET /auth/callback?error") {
            return Err("Google sign-in cancelled.".into());
        }
    }
    Err("Google sign-in timed out.".into())
}

#[tauri::command]
pub async fn cloud_login() -> Result<Value> {
    let (origin, key) = config()?;
    if let Some(s) = session()?.as_ref() {
        return Ok(s.user.clone());
    }
    let settings = client()?
        .get(format!("{origin}/auth/v1/settings"))
        .header("apikey", key)
        .timeout(Duration::from_secs(10))
        .send()
        .await
        .and_then(|response| response.error_for_status())
        .map_err(|_| NETWORK)?
        .json::<Value>()
        .await
        .map_err(|_| NETWORK)?;
    match settings["external"]["google"].as_bool() {
        Some(true) => {}
        Some(false) => {
            return Err("Google sign-in is disabled in Supabase. Use email instead.".into())
        }
        None => return Err(NETWORK.into()),
    }
    let mut bytes = [0u8; 32];
    OsRng.fill_bytes(&mut bytes);
    let verifier = URL_SAFE_NO_PAD.encode(bytes);
    let challenge = URL_SAFE_NO_PAD.encode(Sha256::digest(verifier.as_bytes()));
    let mut url = Url::parse(&format!("{origin}/auth/v1/authorize")).map_err(|_| UNAVAILABLE)?;
    url.query_pairs_mut()
        .append_pair("provider", "google")
        .append_pair("redirect_to", CALLBACK)
        .append_pair("code_challenge", &challenge)
        .append_pair("code_challenge_method", "s256")
        .append_pair("prompt", "select_account");
    let code = tauri::async_runtime::spawn_blocking(move || browser(url))
        .await
        .map_err(|_| "Browser unavailable")??;
    let response = client()?
        .post(format!("{origin}/auth/v1/token?grant_type=pkce"))
        .header("apikey", key)
        .json(&json!({"auth_code":code,"code_verifier":verifier}))
        .send()
        .await
        .map_err(|_| NETWORK)?;
    let data: Value = response
        .error_for_status()
        .map_err(|_| SIGN_IN)?
        .json()
        .await
        .map_err(|_| SIGN_IN)?;
    if !data["user"]["identities"]
        .as_array()
        .is_some_and(|ids| ids.iter().any(|i| i["provider"] == "google"))
    {
        return Err("A confirmed Google account is required.".into());
    }
    install(parse_session(&data)?)
}

fn parse_session(data: &Value) -> Result<Session> {
    let identity = &data["user"];
    if identity["is_anonymous"] == true
        || !identity["email_confirmed_at"]
            .as_str()
            .is_some_and(|s| !s.is_empty())
    {
        return Err("A verified email is required.".into());
    }
    let email = identity["email"]
        .as_str()
        .filter(|s| s.contains('@'))
        .ok_or(SIGN_IN)?;
    let user = json!({"email":email,"name":identity["user_metadata"]["full_name"].as_str().unwrap_or(email)});
    let token = data["access_token"]
        .as_str()
        .filter(|s| !s.is_empty())
        .ok_or(SIGN_IN)?
        .to_owned();
    let expires = Instant::now()
        + Duration::from_secs(data["expires_in"].as_u64().ok_or(SIGN_IN)?.min(86400));
    Ok(Session {
        token,
        user,
        expires,
    })
}

fn install(next: Session) -> Result<Value> {
    let mut active = session()?;
    if active.is_some() {
        return Err("Sign out before changing accounts.".into());
    }
    let user = next.user.clone();
    *active = Some(next);
    Ok(user)
}

fn email_result(data: &Value, signup: bool) -> Result<Option<Session>> {
    if signup && (data["access_token"].is_null() || data["user"]["email_confirmed_at"].is_null()) {
        return Ok(None);
    }
    parse_session(data).map(Some)
}

async fn email_auth(email: String, password: String, signup: bool) -> Result<Value> {
    let (origin, key) = config()?;
    if session()?.is_some() {
        return Err("Sign out before changing accounts.".into());
    }
    let email = email.trim();
    if email.len() > 320 || !email.contains('@') || password.is_empty() {
        return Err("Enter an email address and password.".into());
    }
    let (path, error) = if signup {
        (
            "signup",
            "Could not register. Check the email and password requirements or try signing in.",
        )
    } else {
        (
            "token?grant_type=password",
            "Sign-in failed. Check your credentials and email verification.",
        )
    };
    let response = client()?
        .post(format!("{origin}/auth/v1/{path}"))
        .header("apikey", key)
        .json(&json!({"email":email,"password":password}))
        .send()
        .await
        .map_err(|_| NETWORK)?;
    let data: Value = response
        .error_for_status()
        .map_err(|_| error)?
        .json()
        .await
        .map_err(|_| error)?;
    match email_result(&data, signup).map_err(|_| error)? {
        Some(s) => install(s),
        None => Ok(Value::Null),
    }
}

#[tauri::command]
pub async fn cloud_email_login(email: String, password: String) -> Result<Value> {
    email_auth(email, password, false).await
}

#[tauri::command]
pub async fn cloud_signup(email: String, password: String) -> Result<Value> {
    email_auth(email, password, true).await
}

#[tauri::command]
pub async fn cloud_logout() -> Result<()> {
    let old = session()?.take();
    if let Some(s) = old {
        let (origin, key) = config()?;
        let _ = client()?
            .post(format!("{origin}/auth/v1/logout?scope=local"))
            .header("apikey", key)
            .bearer_auth(s.token)
            .send()
            .await;
    }
    Ok(())
}

fn allowed(name: &str) -> bool {
    matches!(
        name,
        "probem_hub"
            | "probem_cloud_token"
            | "probem_finding"
            | "probem_screenshot"
            | "probem_publish"
            | "probem_open"
            | "probem_manage_links"
            | "probem_join_link"
            | "probem_invite"
            | "probem_respond"
            | "probem_revoke"
            | "probem_note"
            | "probem_unpublish"
    )
}
#[tauri::command]
pub async fn cloud_rpc(name: String, args: Value) -> Result<Value> {
    if !allowed(&name) || !args.is_object() {
        return Err("Unknown collaboration request.".into());
    }
    let (origin, key) = config()?;
    let token = session()?.as_ref().ok_or(SIGN_IN)?.token.clone();
    let response = client()?
        .post(format!("{origin}/rest/v1/rpc/{name}"))
        .header("apikey", key)
        .bearer_auth(&token)
        .json(&args)
        .send()
        .await
        .map_err(|_| NETWORK)?;
    let status = response.status();
    let ok = status.is_success();
    let body = response.bytes().await.map_err(|_| NETWORK)?;
    check_response(&token, status)?;
    if body.is_empty() && ok {
        return Ok(Value::Null);
    }
    let result: Value = serde_json::from_slice(&body).map_err(|_| "Unexpected cloud response")?;
    if !ok {
        if result["code"] == "PGRST202" {
            return Err("Project sharing is not available yet. Ask the Supabase administrator to apply the latest Probem sharing migrations and check the API schema cache.".into());
        }
        return Err(result["message"]
            .as_str()
            .unwrap_or("Cloud request failed.")
            .chars()
            .take(240)
            .collect());
    }
    Ok(result)
}

fn check_response(token: &str, status: reqwest::StatusCode) -> Result<()> {
    let mut current = session()?;
    if !current.as_ref().is_some_and(|s| s.token == token) {
        return Err(SIGN_IN.into());
    }
    if status.as_u16() == 401 {
        *current = None;
        return Err(SIGN_IN.into());
    }
    Ok(())
}

fn revision(rows: &Value) -> Result<String> {
    match rows.as_array().map(Vec::as_slice) {
        Some([]) => Ok("0".into()),
        Some([row]) => row["revision"]
            .as_u64()
            .map(|n| n.to_string())
            .ok_or_else(|| "Invalid cloud revision.".into()),
        _ => Err("Unexpected cloud signals response.".into()),
    }
}

#[tauri::command]
pub async fn cloud_watch() -> Result<String> {
    // Reuse the connection pool across polls. Credentials stay on each request.
    static POLL: std::sync::LazyLock<Result<Client>> = std::sync::LazyLock::new(client);
    let (origin, key) = config()?;
    let token = session()?.as_ref().ok_or(SIGN_IN)?.token.clone();
    let response = POLL
        .as_ref()
        .map_err(|_| NETWORK)?
        .get(format!("{origin}/rest/v1/probem_signals?select=revision"))
        .header("apikey", key)
        .bearer_auth(&token)
        .send()
        .await
        .map_err(|_| NETWORK)?;
    let status = response.status();
    if !status.is_success() {
        check_response(&token, status)?;
        return Err("Cloud updates are unavailable.".into());
    }
    let rows: Value = response.json().await.map_err(|_| NETWORK)?;
    check_response(&token, status)?;
    revision(&rows)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn only_project_endpoints() {
        assert!(valid_origin("https://abc123.supabase.co"));
        for origin in [
            "http://abc.supabase.co",
            "https://evil.net/a.supabase.co",
            "https://user@abc.supabase.co",
            "https://abc.supabase.co.example",
        ] {
            assert!(!valid_origin(origin))
        }
        assert!(allowed("probem_hub"));
        assert!(!allowed("probem_open/../users"));
    }
    #[test]
    fn loopback_callback_only() {
        let request = "GET /auth/callback?code=abc HTTP/1.1\r\nHost: 127.0.0.1:42873\r\n\r\n";
        assert_eq!(callback(request).as_deref(), Some("abc"));
        assert_eq!(callback(&request.replace("127.0.0.1", "other")), None);
        assert_eq!(callback(&request.replace("callback", "other")), None);
    }

    #[test]
    fn pending_registration_never_starts_a_session() {
        assert!(email_result(&json!({"email":"pending@example.org"}), true)
            .unwrap()
            .is_none());
        let mut data = json!({"access_token":"fixture","expires_in":3600,"user":{"email":"qa@example.org","email_confirmed_at":null}});
        assert!(email_result(&data, false).is_err());
        assert!(email_result(&data, true).unwrap().is_none());
        data["user"]["email_confirmed_at"] = json!("2026-01-01T00:00:00Z");
        for signup in [false, true] {
            let record = email_result(&data, signup).unwrap().unwrap();
            assert_eq!(
                record.user,
                json!({"email":"qa@example.org","name":"qa@example.org"})
            );
        }
        data["user"]["is_anonymous"] = json!(true);
        assert!(email_result(&data, false).is_err());
        assert!(email_result(&data, true).is_err());
    }

    #[test]
    fn signal_only_returns_one_exact_revision() {
        assert_eq!(revision(&json!([])).unwrap(), "0");
        assert_eq!(
            revision(&json!([{"revision":9007199254740993u64}])).unwrap(),
            "9007199254740993"
        );
        for invalid in [
            json!([{"revision":1},{"revision":2}]),
            json!({"message":"private"}),
            json!([{"revision":-1}]),
        ] {
            assert!(revision(&invalid).is_err());
        }
    }
}
