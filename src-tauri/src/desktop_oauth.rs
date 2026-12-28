//! Native desktop authorization. Provider tokens are used once to read the
//! provider's stable account ID. Probem issues and stores its own sessions.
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
    time::{Duration, Instant},
};

const PATH: &str = "/auth/callback";
const TIMEOUT: Duration = Duration::from_secs(150);

#[derive(Clone, Copy)]
pub(crate) enum Provider {
    Google,
    GitHub,
}

impl Provider {
    pub(crate) fn parse(value: &str) -> Result<Self> {
        match value {
            "google" => Ok(Self::Google),
            "github" => Ok(Self::GitHub),
            _ => Err("Choose Google or GitHub".into()),
        }
    }

    pub(crate) fn name(self) -> &'static str {
        match self {
            Self::Google => "google",
            Self::GitHub => "github",
        }
    }

    fn config(self) -> Result<(String, Option<String>)> {
        let get = |key| {
            std::env::var(key)
                .ok()
                .filter(|value| !value.trim().is_empty())
        };
        match self {
            Self::Google => Ok((
                get("PROBEM_GOOGLE_CLIENT_ID")
                    .ok_or("Configure Google sign-in for Probem Desktop.")?,
                get("PROBEM_GOOGLE_CLIENT_SECRET"),
            )),
            Self::GitHub => Ok((
                get("PROBEM_GITHUB_CLIENT_ID")
                    .ok_or("Configure GitHub sign-in for Probem Desktop.")?,
                Some(
                    get("PROBEM_GITHUB_CLIENT_SECRET")
                        .ok_or("Configure the GitHub OAuth client secret.")?,
                ),
            )),
        }
    }

    fn authorization(self, id: &str, redirect: &str, state: &str, verifier: &str) -> Result<Url> {
        let mut url = Url::parse(match self {
            Self::Google => "https://accounts.google.com/o/oauth2/v2/auth",
            Self::GitHub => "https://github.com/login/oauth/authorize",
        })
        .map_err(|_| "Invalid OAuth endpoint")?;
        let challenge = URL_SAFE_NO_PAD.encode(Sha256::digest(verifier.as_bytes()));
        let mut query = url.query_pairs_mut();
        query.extend_pairs([
            ("response_type", "code"),
            ("client_id", id),
            ("redirect_uri", redirect),
            ("state", state),
            ("code_challenge", &challenge),
            ("code_challenge_method", "S256"),
        ]);
        if matches!(self, Self::Google) {
            query
                .append_pair("scope", "openid")
                .append_pair("prompt", "select_account");
        }
        drop(query);
        Ok(url)
    }

    pub(crate) async fn subject(self) -> Result<String> {
        let (id, secret) = self.config()?;
        let listener = TcpListener::bind(("127.0.0.1", 0))
            .map_err(|_| "Could not open the local sign-in callback.")?;
        let host = listener
            .local_addr()
            .map_err(|_| "Could not resolve the local sign-in callback.")?
            .to_string();
        let redirect = format!("http://{host}{PATH}");
        let state = random_token();
        let verifier = random_token();
        let url = self.authorization(&id, &redirect, &state, &verifier)?;
        let code = tauri::async_runtime::spawn_blocking(move || {
            wait_for_code(listener, &url, &host, &state)
        })
        .await
        .map_err(|_| "Browser unavailable")??;

        let http = Client::builder()
            .https_only(true)
            .redirect(Policy::none())
            .timeout(Duration::from_secs(20))
            .build()
            .map_err(|_| "Could not start the OAuth connection.")?;
        let token_endpoint = match self {
            Self::Google => "https://oauth2.googleapis.com/token",
            Self::GitHub => "https://github.com/login/oauth/access_token",
        };
        let mut form = vec![
            ("grant_type", "authorization_code"),
            ("client_id", id.as_str()),
            ("redirect_uri", &redirect),
            ("code", &code),
            ("code_verifier", &verifier),
        ];
        if let Some(secret) = &secret {
            form.push(("client_secret", secret));
        }
        let response: Value = http
            .post(token_endpoint)
            .header("Accept", "application/json")
            .form(&form)
            .send()
            .await
            .and_then(|response| response.error_for_status())
            .map_err(|_| "The provider could not complete sign-in.")?
            .json()
            .await
            .map_err(|_| "The provider returned an unreadable sign-in response.")?;
        let token = response["access_token"]
            .as_str()
            .filter(|token| !token.is_empty())
            .ok_or("The provider rejected sign-in. Check the OAuth app configuration.")?;

        let user = match self {
            Self::Google => http.get("https://openidconnect.googleapis.com/v1/userinfo"),
            Self::GitHub => http
                .get("https://api.github.com/user")
                .header("Accept", "application/vnd.github+json")
                .header("User-Agent", "Probem"),
        }
        .bearer_auth(token)
        .send()
        .await
        .and_then(|response| response.error_for_status())
        .map_err(|_| "Could not verify the provider identity.")?
        .json::<Value>()
        .await
        .map_err(|_| "Could not verify the provider identity.")?;
        self.profile_subject(&user)
    }

    fn profile_subject(self, user: &Value) -> Result<String> {
        match self {
            Self::Google => user["sub"]
                .as_str()
                .filter(|id| {
                    !id.is_empty()
                        && id.len() <= 255
                        && id
                            .bytes()
                            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_'))
                })
                .map(str::to_owned),
            Self::GitHub => user["id"]
                .as_u64()
                .filter(|id| *id > 0)
                .map(|id| id.to_string()),
        }
        .ok_or_else(|| "The provider did not return a stable account ID.".into())
    }
}

pub(crate) fn status() -> Value {
    json!({"google":Provider::Google.config().is_ok(),"github":Provider::GitHub.config().is_ok()})
}

pub(crate) fn open_browser(url: &Url) -> Result<()> {
    #[cfg(target_os = "windows")]
    let mut command = {
        let mut command = Command::new("rundll32.exe");
        command.arg("url.dll,FileProtocolHandler");
        command
    };
    #[cfg(target_os = "macos")]
    let mut command = Command::new("open");
    #[cfg(not(any(target_os = "windows", target_os = "macos")))]
    let mut command = Command::new("xdg-open");
    let mut child = command
        .arg(url.as_str())
        .spawn()
        .map_err(|_| "Could not open the browser.")?;
    std::thread::spawn(move || {
        let _ = child.wait();
    });
    Ok(())
}

// None is an unrelated request. A matched cancellation ends only this attempt.
fn callback(request: &str, host: &str, state: &str) -> Option<Result<String>> {
    let (headers, _) = request.split_once("\r\n\r\n")?;
    let mut lines = headers.split("\r\n");
    let mut first = lines.next()?.split_ascii_whitespace();
    if first.next()? != "GET" {
        return None;
    }
    let query = first.next()?.strip_prefix(PATH)?.strip_prefix('?')?;
    let mut hosts = lines
        .filter_map(|line| line.split_once(':'))
        .filter(|(name, _)| name.eq_ignore_ascii_case("host"));
    if hosts.next()?.1.trim() != host || hosts.next().is_some() {
        return None;
    }
    let url = Url::parse(&format!("http://{host}{PATH}?{query}")).ok()?;
    let args = url.query_pairs().collect::<Vec<_>>();
    let unique = |key| {
        let mut matches = args.iter().filter(|(name, _)| name == key);
        let first = matches.next()?.1.as_ref();
        matches.next().is_none().then_some(first)
    };
    if unique("state")? != state {
        return None;
    }
    if unique("error").is_some() {
        return Some(Err("Provider sign-in was cancelled or denied.".into()));
    }
    let code = unique("code")?;
    (!code.is_empty() && code.len() <= 2048).then(|| Ok(code.to_owned()))
}

fn wait_for_code(listener: TcpListener, url: &Url, host: &str, state: &str) -> Result<String> {
    listener
        .set_nonblocking(true)
        .map_err(|_| "Local sign-in callback unavailable.")?;
    open_browser(url)?;
    let deadline = Instant::now() + TIMEOUT;
    while Instant::now() < deadline {
        let (mut stream, _) = match listener.accept() {
            Ok(pair) => pair,
            Err(error) if error.kind() == std::io::ErrorKind::WouldBlock => {
                std::thread::sleep(Duration::from_millis(100));
                continue;
            }
            Err(_) => return Err("Local sign-in callback unavailable.".into()),
        };
        if stream.set_nonblocking(false).is_err() {
            continue;
        }
        let request_deadline = deadline.min(Instant::now() + Duration::from_secs(2));
        let _ = stream.set_write_timeout(Some(Duration::from_secs(1)));
        let mut request = [0; 8192];
        let mut len = 0;
        while len < request.len() && Instant::now() < request_deadline {
            let _ = stream.set_read_timeout(Some(
                request_deadline
                    .saturating_duration_since(Instant::now())
                    .max(Duration::from_millis(1)),
            ));
            match stream.read(&mut request[len..]) {
                Ok(0) | Err(_) => break,
                Ok(n) => len += n,
            }
            if request[..len].windows(4).any(|bytes| bytes == b"\r\n\r\n") {
                break;
            }
        }
        let result = std::str::from_utf8(&request[..len])
            .ok()
            .and_then(|request| callback(request, host, state));
        let reply = if result.is_some() {
            b"HTTP/1.1 200 OK\r\nContent-Type: text/plain\r\nReferrer-Policy: no-referrer\r\nCache-Control: no-store\r\nConnection: close\r\n\r\nReturn to Probem to check sign-in.".as_slice()
        } else {
            b"HTTP/1.1 400 Bad Request\r\nConnection: close\r\nContent-Length: 0\r\n\r\n".as_slice()
        };
        let _ = stream.write_all(reply);
        if let Some(result) = result {
            return result;
        }
    }
    Err("Provider sign-in timed out.".into())
}

fn random_token() -> String {
    let mut bytes = [0; 32];
    OsRng.fill_bytes(&mut bytes);
    URL_SAFE_NO_PAD.encode(bytes)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn authorization_requests_use_provider_endpoints_and_pkce() {
        let redirect = "http://127.0.0.1:49312/auth/callback";
        for (provider, host) in [
            (Provider::Google, "accounts.google.com"),
            (Provider::GitHub, "github.com"),
        ] {
            let url = provider
                .authorization("fixture", redirect, "fixture-state", "fixture-verifier")
                .unwrap();
            assert_eq!(url.host_str(), Some(host));
            let args = url
                .query_pairs()
                .collect::<std::collections::HashMap<_, _>>();
            assert_eq!(args["redirect_uri"], redirect);
            assert_eq!(args["state"], "fixture-state");
            assert_eq!(args["code_challenge_method"], "S256");
            assert_eq!(args["code_challenge"].len(), 43);
            assert_eq!(
                args.get("scope").map(|scope| scope.as_ref()),
                matches!(provider, Provider::Google).then_some("openid")
            );
        }
    }

    #[test]
    fn callback_accepts_only_the_current_loopback_flow() {
        let host = "127.0.0.1:49312";
        let request = |target| format!("GET {target} HTTP/1.1\r\nHost: {host}\r\n\r\n");
        assert_eq!(
            callback(
                &request("/auth/callback?state=ours&code=a%2Bb"),
                host,
                "ours"
            )
            .unwrap()
            .unwrap(),
            "a+b"
        );
        for target in [
            "/auth/callback?state=other&code=a",
            "/auth/callback?state=ours&state=other&code=a",
            "/auth/callback?code=a",
            "/auth/callback?state=other&error=access_denied",
            "/wrong?state=ours&code=a",
        ] {
            assert!(callback(&request(target), host, "ours").is_none());
        }
        assert!(callback(
            &request("/auth/callback?state=ours&error=access_denied"),
            host,
            "ours"
        )
        .unwrap()
        .is_err());
        assert!(callback(
            &request("/auth/callback?state=ours&code=a"),
            "127.0.0.1:49313",
            "ours"
        )
        .is_none());
    }

    #[test]
    fn account_links_use_stable_ids_and_ignore_matching_email() {
        let profile = json!({"sub":"google-123","id":456,"email":"same@example.test"});
        assert_eq!(
            Provider::Google.profile_subject(&profile).unwrap(),
            "google-123"
        );
        assert_eq!(Provider::GitHub.profile_subject(&profile).unwrap(), "456");
        for provider in [Provider::Google, Provider::GitHub] {
            assert!(provider
                .profile_subject(&json!({"email":"same@example.test"}))
                .is_err());
        }
    }
}
