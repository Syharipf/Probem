use crate::domain::Result;
use reqwest::{redirect::Policy, Client, Method, Url};
use serde_json::{json, Value};
use std::time::{Duration, Instant};

const BODY_LIMIT: usize = 64 * 1024;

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

pub(super) async fn execute(state: &Value, role: &str, data: &Value) -> Result<Value> {
    if role != "personal" || state["ready"] != true || data["version"] != state["version"] {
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
    let url = endpoint(data["url"].as_str().ok_or("Provide a local URL.")?)?;
    let origin = url.origin().ascii_serialization();
    let body = data["body"].as_str().ok_or("Invalid request body.")?;
    let client = Client::builder()
        .no_proxy()
        .redirect(Policy::none())
        .timeout(Duration::from_secs(10))
        .build()
        .map_err(|_| "HTTP client unavailable.")?;
    let mut request = client.request(method.clone(), url);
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
    // Only compare the status. Never persist request paths, credentials, bodies or response headers.
    let start = Instant::now();
    let response = request.send().await.map_err(|err| {
        if err.is_timeout() {
            "No response within 10 seconds."
        } else {
            "Local request failed. Check the service address and port."
        }
    })?;
    let elapsed = start.elapsed().as_millis();
    let actual = response.status().as_u16();
    Ok(
        json!({"case":data["case"],"version":data["version"],"category":"API Testing",
        "status":if u64::from(actual)==expected {"pass"}else{"fail"},
        "evidence":format!("HTTP client · {method} {origin} · Expected {expected} · Received {actual} · {elapsed} ms to headers")}),
    )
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
