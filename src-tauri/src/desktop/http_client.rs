use crate::domain::Result;
use reqwest::{redirect::Policy, Client, Method, Url};
use serde_json::{json, Value};
use std::time::{Duration, Instant};

const BODY_LIMIT: usize = 64 * 1024;
const RESPONSE_LIMIT: usize = 256 * 1024;

fn endpoint(raw: &str) -> Result<Url> {
    let invalid =
        "Use an HTTP URL on localhost, 127.0.0.1 or [::1] without credentials or a fragment.";
    if raw.len() > 2048 || raw.chars().any(char::is_control) {
        return Err(invalid.into());
    }
    let mut url = Url::parse(raw).map_err(|_| invalid)?;
    if url.scheme() != "http"
        || !url.username().is_empty()
        || url.password().is_some()
        || url.fragment().is_some()
        || url.port() == Some(0)
    {
        return Err(invalid.into());
    }
    match url.host_str() {
        Some("localhost") => url.set_host(Some("127.0.0.1")).map_err(|_| invalid)?,
        Some("127.0.0.1" | "[::1]") => (),
        _ => return Err(invalid.into()),
    }
    Ok(url)
}

fn https_endpoint(raw: &str) -> Option<Url> {
    if raw.len() > 2048 || raw.chars().any(char::is_control) {
        return None;
    }
    let url = Url::parse(raw).ok()?;
    (url.scheme() == "https"
        && url.has_host()
        && url.username().is_empty()
        && url.password().is_none()
        && url.fragment().is_none()
        && url.port() != Some(0))
    .then_some(url)
}

fn saved_endpoint(raw: &str) -> Option<Url> {
    endpoint(raw).ok().or_else(|| https_endpoint(raw))
}

fn destination(state: &Value, data: &Value, method: &Method) -> Result<(Url, Option<String>)> {
    let url = saved_endpoint(data["url"].as_str().ok_or("Provide a request URL.")?)
        .ok_or("Use a loopback URL or the HTTPS origin of a saved Staging endpoint.")?;
    let catalog = &state["catalog"];
    let rows = catalog["endpoints"]
        .as_array()
        .map(Vec::as_slice)
        .unwrap_or_default();
    let environments = catalog["configuration"]
        .as_array()
        .map(Vec::as_slice)
        .unwrap_or_default();
    let matches_origin = |row: &Value| {
        row["value"]
            .as_str()
            .and_then(saved_endpoint)
            .is_some_and(|saved| saved.origin() == url.origin())
    };
    let environment = |row: &Value| {
        environments
            .iter()
            .find(|env| env["id"] == row["environment"])
    };
    let production = rows
        .iter()
        .filter(|row| matches_origin(row))
        .any(|row| environment(row).is_some_and(|env| env["status"] == "Production"));
    let selected = if let Some(id) = data["endpointId"].as_str() {
        let row = rows
            .iter()
            .find(|row| row["id"] == id && matches_origin(row))
            .ok_or("The request origin must match the selected saved endpoint.")?;
        Some(environment(row).ok_or("Choose an endpoint assigned to an environment.")?)
    } else {
        None
    };
    if url.scheme() == "https"
        && !selected
            .is_some_and(|env| matches!(env["status"].as_str(), Some("Staging" | "Production")))
    {
        return Err("Select a saved Staging or Production HTTPS endpoint.".into());
    }
    if production
        && !matches!(*method, Method::GET | Method::HEAD)
        && !(data["productionConfirmed"] == true
            && selected.is_some_and(|env| env["status"] == "Production"))
    {
        return Err("Select the Production endpoint and confirm the data-changing request.".into());
    }
    let environment = selected
        .and_then(|env| env["id"].as_str())
        .or(data["environmentId"].as_str());
    Ok((url, environment.map(str::to_owned)))
}

pub(super) async fn execute(state: &Value, role: &str, data: &Value) -> Result<Value> {
    if role != "personal"
        || !(state["ready"] == true || crate::domain::execution_ready(state))
        || data["version"] != state["version"]
    {
        return Err("Confirm readiness in the current personal project.".into());
    }
    if !state["cases"].as_array().is_some_and(|cases| {
        cases.iter().any(|c| {
            c["id"] == data["case"] && matches!(c["gate"].as_str(), Some("optional" | "mandatory"))
        })
    }) {
        return Err("Choose a non-latency case.".into());
    }
    let method = match data["method"].as_str() {
        Some("GET") => Method::GET,
        Some("HEAD") => Method::HEAD,
        Some("POST") => Method::POST,
        Some("PUT") => Method::PUT,
        Some("PATCH") => Method::PATCH,
        Some("DELETE") => Method::DELETE,
        _ => return Err("Unsupported HTTP method.".into()),
    };
    let expected = data["expected"]
        .as_u64()
        .filter(|v| (200..=599).contains(v))
        .ok_or("Expected status must be 200–599.")?;
    let (url, environment_id) = destination(state, data, &method)?;
    let origin = url.origin().ascii_serialization();
    let body = data["body"].as_str().ok_or("Invalid request body.")?;
    let client = Client::builder()
        .no_proxy()
        .redirect(Policy::none())
        .timeout(Duration::from_secs(10))
        .build()
        .map_err(|_| "HTTP client unavailable.")?;
    let mut request = client.request(method.clone(), url);
    if let Some(name) = data["tokenVariable"]
        .as_str()
        .filter(|name| !name.is_empty())
    {
        if data["endpointId"].as_str().is_none()
            || name.len() > 128
            || !name
                .bytes()
                .next()
                .is_some_and(|ch| ch.is_ascii_alphabetic() || ch == b'_')
            || !name
                .bytes()
                .all(|ch| ch.is_ascii_alphanumeric() || ch == b'_')
        {
            return Err("Choose a saved endpoint and a valid environment variable name.".into());
        }
        let token = std::env::var(name)
            .ok()
            .filter(|value| !value.is_empty() && value.len() <= 8192)
            .ok_or("The token environment variable is unavailable.")?;
        let authorization = reqwest::header::HeaderValue::from_str(&format!("Bearer {token}"))
            .map_err(|_| "The token environment variable contains an invalid header value.")?;
        request = request.header(reqwest::header::AUTHORIZATION, authorization);
    }
    if !body.is_empty() {
        if !matches!(method, Method::POST | Method::PUT | Method::PATCH)
            || body.len() > BODY_LIMIT
            || serde_json::from_str::<Value>(body).is_err()
        {
            return Err("Provide valid JSON up to 64 KiB for POST, PUT or PATCH.".into());
        }
        request = request
            .header("Content-Type", "application/json")
            .body(body.to_owned());
    }
    let body_needle = assertion_text(data, "bodyContains")?;
    let header_needle = assertion_text(data, "headerContains")?;
    let header_name = assertion_text(data, "headerName")?
        .map(|name| {
            reqwest::header::HeaderName::from_bytes(name.as_bytes())
                .map_err(|_| "Invalid response header name.")
        })
        .transpose()?;
    if header_name.is_some() != header_needle.is_some() {
        return Err("Enter both response header and expected text.".into());
    }
    let deadline = match data.get("maxMs") {
        None => None,
        Some(value) => Some(
            value
                .as_u64()
                .filter(|ms| (1..=10000).contains(ms))
                .ok_or("Response threshold must be 1–10000 ms.")?,
        ),
    };
    let start = Instant::now();
    let mut response = request.send().await.map_err(|err| {
        if err.is_timeout() {
            "No response within 10 seconds."
        } else {
            "Request failed. Check the service address and connection."
        }
    })?;
    let elapsed = start.elapsed().as_millis();
    let actual = response.status().as_u16();
    let mut passed = u64::from(actual) == expected;
    let mut evidence = format!("HTTP client · {method} {origin} · Expected {expected} · Received {actual} · {elapsed} ms to headers");
    if let Some((name, needle)) = header_name.zip(header_needle) {
        let matched = response
            .headers()
            .get_all(name)
            .iter()
            .any(|value| value.to_str().is_ok_and(|value| value.contains(needle)));
        append_check(&mut evidence, &mut passed, "Header contains", matched);
    }
    if let Some(needle) = body_needle {
        let mut bytes = Vec::new();
        let mut truncated = false;
        loop {
            match response.chunk().await {
                Ok(Some(chunk)) if bytes.len() + chunk.len() <= RESPONSE_LIMIT => {
                    bytes.extend_from_slice(&chunk)
                }
                Ok(Some(chunk)) => {
                    bytes.extend_from_slice(&chunk[..RESPONSE_LIMIT - bytes.len()]);
                    truncated = true;
                    break;
                }
                Ok(None) => break,
                Err(_) => {
                    truncated = true;
                    break;
                }
            }
        }
        append_check(
            &mut evidence,
            &mut passed,
            if truncated {
                "Body contains (bounded response)"
            } else {
                "Body contains"
            },
            String::from_utf8_lossy(&bytes).contains(needle),
        );
    }
    if let Some(max_ms) = deadline {
        append_check(
            &mut evidence,
            &mut passed,
            "Response time",
            elapsed <= u128::from(max_ms),
        );
    }
    let mut result = json!({"case":data["case"],"version":data["version"],"category":"API Testing","durationMs":elapsed,
        "status":if passed {"pass"}else{"fail"}, "evidence":evidence});
    if let Some(id) = environment_id {
        result["environmentId"] = json!(id);
    }
    if let Some(id) = data["deviceId"].as_str() {
        result["deviceId"] = json!(id);
    }
    Ok(result)
}

fn assertion_text<'a>(data: &'a Value, key: &str) -> Result<Option<&'a str>> {
    match data.get(key) {
        None => Ok(None),
        Some(value) => value
            .as_str()
            .filter(|text| text.len() <= 1024)
            .map(|text| Some(text).filter(|text| !text.is_empty()))
            .ok_or_else(|| "Expected assertion text under 1024 bytes.".into()),
    }
}

fn append_check(evidence: &mut String, passed: &mut bool, label: &str, matched: bool) {
    *passed &= matched;
    evidence.push_str(&format!(
        " · {label} {}",
        if matched { "passed" } else { "failed" }
    ));
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::{
        io::{Read, Write},
        net::TcpListener,
        thread,
    };
    #[test]
    fn loopback_only() {
        for value in [
            "http://example.org/",
            "http://127.0.0.1@example.org",
            "file:///tmp",
            "http://user@localhost",
            "http://localhost.example.org",
            "https://localhost",
            "http://localhost:0",
        ] {
            assert!(endpoint(value).is_err(), "{value}");
        }
        assert_eq!(
            endpoint("http://localhost:8080").unwrap().host_str(),
            Some("127.0.0.1")
        );
        assert!(endpoint("http://[::1]/").is_ok());
    }
    #[test]
    fn configured_production_requires_a_matching_endpoint_and_confirmation() {
        let state = json!({"catalog":{
            "endpoints":[{"id":"ep","value":"https://production.example.test/health","environment":"prod"}],
            "configuration":[{"id":"prod","status":"Production"}]
        }});
        let mut request = json!({"url":"https://production.example.test/orders"});
        assert!(destination(&state, &request, &Method::GET).is_err());
        request["endpointId"] = json!("ep");
        assert!(destination(&state, &request, &Method::GET).is_ok());
        assert!(destination(&state, &request, &Method::DELETE).is_err());
        request["productionConfirmed"] = json!(true);
        assert_eq!(
            destination(&state, &request, &Method::DELETE)
                .unwrap()
                .1
                .as_deref(),
            Some("prod")
        );
        request["url"] = json!("https://other.example.test/orders");
        assert!(destination(&state, &request, &Method::DELETE).is_err());
    }
    #[test]
    fn invalid_requests_never_reach_the_service() {
        let server = TcpListener::bind("127.0.0.1:0").unwrap();
        server.set_nonblocking(true).unwrap();
        let state = json!({"ready":true,"version":4,"cases":[{"id":1,"gate":"mandatory"},{"id":2,"gate":"latency"}]});
        let template = json!({"version":4,"case":1,"expected":200,"method":"POST","url":format!("http://{}",server.local_addr().unwrap()),"body":""});
        tauri::async_runtime::block_on(async {
            for (key, value) in [
                ("version", json!(3)),
                ("case", json!(2)),
                ("case", json!(3)),
                ("method", json!("CONNECT")),
                ("expected", json!(600)),
                ("body", json!("{")),
                ("body", json!(" ".repeat(BODY_LIMIT + 1))),
            ] {
                let mut data = template.clone();
                data[key] = value;
                assert!(execute(&state, "personal", &data).await.is_err());
            }
        });
        assert_eq!(
            server.accept().unwrap_err().kind(),
            std::io::ErrorKind::WouldBlock
        );
    }
    #[test]
    fn status_checks_do_not_follow_redirects_or_store_secrets() {
        let server = TcpListener::bind("127.0.0.1:0").unwrap();
        let addr = server.local_addr().unwrap();
        let service = thread::spawn(move || {
            for _ in 0..2 {
                let (mut socket, _) = server.accept().unwrap();
                let mut buf = [0u8; 2048];
                assert!(socket.read(&mut buf).unwrap() > 0);
                socket.write_all(b"HTTP/1.1 302 Found\r\nLocation: http://127.0.0.1:1/secret\r\nContent-Length: 0\r\n\r\n").unwrap();
            }
        });
        use crate::workspace::{live, open, perform};
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        crate::projects::seed_test_projects(root);
        let mut db = open(root, "P1").unwrap();
        for (op, mut payload) in [
            ("requirement", json!({"title":"Checkout"})),
            (
                "case",
                json!({"req":1,"title":"Order","gate":"mandatory","key":"order","expected":"Confirmed"}),
            ),
            (
                "ready",
                json!({"build":true,"access":true,"data":true,"target":true,"plugins":true}),
            ),
        ] {
            payload["version"] = live(&db).unwrap()["version"].clone();
            perform(&mut db, root, "P1", "personal", op, &payload).unwrap();
        }
        let mut data = json!({"version":4,"case":1,"expected":302,"method":"POST","url":format!("http://{addr}/secret?key=secret"),"body":"{\"key\":\"secret\"}"});
        tauri::async_runtime::block_on(async {
            assert!(execute(&live(&db).unwrap(), "lead", &data).await.is_err());
            for (expected, result) in [(302, "pass"), (200, "fail")] {
                let state = live(&db).unwrap();
                data["version"] = state["version"].clone();
                data["expected"] = json!(expected);
                let payload = execute(&state, "personal", &data).await.unwrap();
                assert_eq!(payload["status"], result);
                assert!(!payload.to_string().contains("secret"));
                perform(&mut db, root, "P1", "personal", "http_test", &payload).unwrap();
            }
        });
        service.join().unwrap();
        drop(db);
        let persisted = live(&open(root, "P1").unwrap()).unwrap();
        assert_eq!(persisted["attempts"][0]["status"], "pass");
        assert_eq!(persisted["attempts"][1]["status"], "fail");
        assert_eq!(persisted["attempts"][1]["category"], "API Testing");
        assert_eq!(persisted["attempts"][1]["source"], "http");
        assert!(!persisted.to_string().contains("secret"));
    }
}
