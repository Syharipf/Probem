use crate::domain::{field, Result};
use reqwest::{redirect::Policy, Client, Url};
use serde_json::{json, Value};
use std::{net::IpAddr, time::Duration};

fn safe_local_url(raw: &str) -> Result<Url> {
    let mut url = Url::parse(raw).map_err(|_| "Use a valid local HTTP or HTTPS URL.")?;
    if raw.len() > 2048
        || raw.chars().any(char::is_control)
        || !matches!(url.scheme(), "http" | "https")
        || !url.username().is_empty()
        || url.password().is_some()
        || url.fragment().is_some()
        || url.query().is_some()
        || url.port() == Some(0)
    {
        return Err("Use local HTTP(S) without credentials, query parameters or anchors.".into());
    }
    if url.host_str() == Some("localhost") {
        url.set_host(Some("127.0.0.1"))
            .map_err(|_| "Invalid loopback address.")?;
    }
    if !url
        .host_str()
        .and_then(|host| host.trim_matches(['[', ']']).parse::<IpAddr>().ok())
        .is_some_and(|host| host.is_loopback())
    {
        return Err("Desktop checks only contact loopback addresses.".into());
    }
    Ok(url)
}

fn candidate<'a>(state: &'a Value, section: &str, id: &str) -> Result<&'a Value> {
    state["catalog"][section]
        .as_array()
        .into_iter()
        .flatten()
        .find(|row| row["id"] == id)
        .ok_or_else(|| "Choose a saved environment record.".into())
}

pub(super) async fn probe(state: &Value, data: &Value) -> Result<Value> {
    let id = field(data, "id")?;
    let kind = field(data, "kind")?;
    if !matches!(kind, "endpoint" | "version") {
        return Err("Choose an endpoint or build version check.".into());
    }
    if kind == "version"
        && !state["catalog"]["configuration"]
            .as_array()
            .into_iter()
            .flatten()
            .any(|environment| environment["versionEndpoint"] == id)
    {
        return Err("Choose a configured version endpoint.".into());
    }
    let endpoint = candidate(state, "endpoints", id)?;
    let url = safe_local_url(field(endpoint, "value")?)?;
    let client = Client::builder()
        .redirect(Policy::none())
        .no_proxy()
        .timeout(Duration::from_secs(5))
        .build()
        .map_err(|_| "Local HTTP checks are unavailable.")?;
    let response = match if kind == "version" {
        client.get(url)
    } else {
        client.head(url)
    }
    .send()
    .await
    {
        Ok(response) => response,
        Err(_) => return Ok(json!({"id":id,"kind":kind,"status":"Unavailable","value":null})),
    };
    let response_status = response.status();
    if kind == "endpoint" {
        return Ok(
            json!({"id":id,"kind":kind,"status":if response_status.is_success() {"Available"} else {"HTTP failure"},"value":response_status.as_u16().to_string()}),
        );
    }
    if !response_status.is_success() {
        return Ok(
            json!({"id":id,"kind":kind,"status":"HTTP failure","value":response_status.as_u16().to_string()}),
        );
    }
    let mut response = response;
    let mut bytes = Vec::new();
    while let Some(chunk) = response
        .chunk()
        .await
        .map_err(|_| "Could not read the version response.")?
    {
        if bytes.len() + chunk.len() > 4096 {
            return Err("The version response is larger than 4 KiB.".into());
        }
        bytes.extend_from_slice(&chunk);
    }
    let json =
        serde_json::from_slice::<Value>(&bytes).map_err(|_| "Expected a JSON version response.")?;
    let version = ["build", "version"]
        .into_iter()
        .find_map(|key| json[key].as_str())
        .filter(|value| {
            !value.is_empty()
                && value.len() <= 64
                && value
                    .bytes()
                    .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_' | b'.' | b'+'))
                && value.bytes().any(|b| b.is_ascii_digit())
        })
        .ok_or("Return a short build or version identifier in the JSON response.")?;
    Ok(json!({"id":id,"kind":kind,"status":"Available","value":version}))
}

fn env_name(name: &str) -> bool {
    !name.is_empty()
        && name.len() <= 128
        && name
            .bytes()
            .enumerate()
            .all(|(i, b)| b == b'_' || b.is_ascii_alphabetic() || i > 0 && b.is_ascii_digit())
}

fn reference_name(row: &Value) -> Option<&str> {
    let reference = row["value"].as_str()?.trim();
    let name = reference
        .strip_prefix("${")
        .and_then(|s| s.strip_suffix('}'))
        .or_else(|| reference.strip_prefix("env."))
        .or_else(|| reference.strip_prefix("process.env."))
        .or_else(|| reference.strip_prefix('$'))
        .unwrap_or(row["title"].as_str()?.trim());
    env_name(name).then_some(name)
}

fn command_name(row: &Value) -> Option<&'static str> {
    match row["title"].as_str()?.trim().to_ascii_lowercase().as_str() {
        "node" | "node.js" => Some("node"),
        "npm" => Some("npm"),
        "bun" => Some("bun"),
        "python" | "python3" => Some("python3"),
        "git" => Some("git"),
        "podman" => Some("podman"),
        "docker" => Some("docker"),
        "java" => Some("java"),
        "go" => Some("go"),
        "cargo" => Some("cargo"),
        "rustc" => Some("rustc"),
        _ => None,
    }
}
fn numeric_version(text: &str) -> Option<&str> {
    text.split(|c: char| !(c.is_ascii_alphanumeric() || matches!(c, '.' | '-' | '+' | ':')))
        .map(|part| part.trim_start_matches('v'))
        .find(|part| {
            part.as_bytes().first().is_some_and(u8::is_ascii_digit)
                && part.contains('.')
                && part.len() < 65
        })
}

async fn version_check(row: &Value) -> Option<String> {
    let tool = command_name(row)?;
    let flag = if tool == "java" {
        "-version"
    } else if tool == "go" {
        "version"
    } else {
        "--version"
    };
    // Invoke only fixed system binaries from the system search paths. Avoid project-provided executables.
    let path = ["/usr/bin", "/usr/local/bin", "/bin"]
        .into_iter()
        .map(|dir| std::path::Path::new(dir).join(tool))
        .find(|path| path.is_file())?;
    let (sender, receiver) = std::sync::mpsc::channel();
    std::thread::spawn(move || {
        use std::process::{Command, Stdio};
        let result = (|| {
            let child = Command::new("/usr/bin/timeout")
                .arg("2s")
                .arg(path)
                .arg(flag)
                .env_clear()
                .env("PATH", "/usr/bin:/bin")
                .current_dir("/")
                .stdin(Stdio::null())
                .stdout(Stdio::piped())
                .stderr(Stdio::piped())
                .spawn()
                .ok()?;
            // Only trusted version binaries are called; their stdout and stderr are small.
            let output = child.wait_with_output().ok()?;
            if !output.status.success() {
                return None;
            }
            numeric_version(&String::from_utf8_lossy(&output.stdout))
                .map(str::to_owned)
                .or_else(|| {
                    numeric_version(&String::from_utf8_lossy(&output.stderr)).map(str::to_owned)
                })
        })();
        let _ = sender.send(result);
    });
    tauri::async_runtime::spawn_blocking(move || {
        receiver.recv_timeout(Duration::from_secs(3)).ok().flatten()
    })
    .await
    .ok()
    .flatten()
}

pub(super) async fn inspect(state: &Value, data: &Value) -> Result<Value> {
    let id = field(data, "id")?;
    let kind = field(data, "kind")?;
    let (status, value) = match kind {
        "variable" => {
            let row = candidate(state, "variables", id)?;
            (
                match reference_name(row) {
                    Some(name) if std::env::var_os(name).is_some() => "Present",
                    Some(_) => "Missing",
                    None => "Unknown variable name",
                },
                None,
            )
        }
        "tool" | "dependency" => {
            let row = candidate(
                state,
                if kind == "tool" {
                    "tools"
                } else {
                    "dependencies"
                },
                id,
            )?;
            let installed = version_check(row).await;
            (
                if installed.is_some() {
                    "Detected"
                } else {
                    "Not detected"
                },
                installed,
            )
        }
        _ => return Err("Choose a variable, tool or dependency.".into()),
    };
    Ok(json!({"id":id,"kind":kind,"status":status,"value":value}))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn environment_checks_are_restricted_to_explicit_local_targets() {
        for raw in [
            "http://localhost:3000/build",
            "https://[::1]/health",
            "http://127.0.0.1/",
        ] {
            assert!(safe_local_url(raw).is_ok(), "{raw}");
        }
        for raw in [
            "https://example.org",
            "http://localhost@other.test/",
            "http://[::]/",
            "http://localhost:0/",
            "http://localhost/?token=1",
            "file:///tmp/index.html",
        ] {
            assert!(safe_local_url(raw).is_err(), "{raw}");
        }
        assert_eq!(
            reference_name(&json!({"title":"TOKEN","value":"env.API_TOKEN"})),
            Some("API_TOKEN")
        );
        assert_eq!(numeric_version("Python 3.11.8"), Some("3.11.8"));
    }
}
