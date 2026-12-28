//! One loopback listener. Public access requires an explicitly trusted HTTPS origin.
mod publish;
use crate::workspace::{
    host::{dispatch, validate},
    logout,
};
use axum::{
    extract::{
        ws::{Message, WebSocket, WebSocketUpgrade},
        DefaultBodyLimit, Path, Query, Request, State,
    },
    http::{HeaderMap, Method, StatusCode, Uri},
    middleware::{self, Next},
    response::{IntoResponse, Response},
    routing::{get, post},
    Json, Router,
};
use serde_json::{json, Value};
use std::{
    collections::HashMap,
    ffi::OsString,
    path::PathBuf,
    sync::{Arc, Mutex},
    time::{Duration, Instant},
};
use tokio::{
    sync::Semaphore,
    time::{sleep, timeout},
};
const LOCAL: &str = "http://127.0.0.1:4780";
static UI: include_dir::Dir = include_dir::include_dir!("$OUT_DIR/host-ui");
#[derive(Default)]
struct Access {
    sessions: HashMap<String, Instant>,
    attempts: Vec<Instant>,
}
impl Drop for Access {
    fn drop(&mut self) {
        for token in self.sessions.keys() {
            let _ = logout(token);
        }
    }
}
impl Access {
    fn check(&mut self, op: &str, token: &str) -> Result<(), StatusCode> {
        self.sessions.retain(|key, expires| {
            if *expires > Instant::now() {
                return true;
            }
            let _ = logout(key);
            false
        });
        if !matches!(
            op,
            "login" | "join" | "resume" | "passkey_login_start" | "passkey_login_finish"
        ) && !self.sessions.contains_key(token)
        {
            return Err(StatusCode::UNAUTHORIZED);
        }
        if matches!(
            op,
            "login" | "join" | "passkey_login_start" | "change_password" | "add_account"
        ) {
            self.attempts
                .retain(|t| t.elapsed() < Duration::from_secs(60));
            if self.attempts.len() >= 15 {
                return Err(StatusCode::TOO_MANY_REQUESTS);
            }
            self.attempts.push(Instant::now());
        }
        Ok(())
    }
}
struct Server {
    root: PathBuf,
    projects: HashMap<String, PathBuf>,
    origins: Vec<String>,
    access: Mutex<Access>,
    workers: Arc<Semaphore>,
    sockets: Arc<Semaphore>,
}
type App = Arc<Server>;
type Params = Query<HashMap<String, String>>;
fn error(code: StatusCode, msg: &str) -> Response {
    (code, Json(json!({"error":msg}))).into_response()
}
async fn guard(State(app): State<App>, req: Request, next: Next) -> Response {
    let origin = req
        .headers()
        .get("origin")
        .and_then(|v| v.to_str().ok())
        .unwrap_or("")
        .to_owned();
    let host = req
        .headers()
        .get("host")
        .and_then(|v| v.to_str().ok())
        .unwrap_or("");
    let native_mcp = req.uri().path() == "/mcp"
        && req.method() == Method::POST
        && !req.headers().contains_key("origin");
    if !app
        .origins
        .iter()
        .any(|url| url.split_once("://").is_some_and(|(_, h)| h == host))
        || (!native_mcp
            && (!origin.is_empty() || req.method() != Method::GET || req.uri().path() == "/live")
            && !app.origins.contains(&origin))
    {
        return StatusCode::FORBIDDEN.into_response();
    }
    let mut res = if req.method() == Method::OPTIONS {
        StatusCode::NO_CONTENT.into_response()
    } else {
        next.run(req).await
    };
    let h = res.headers_mut();
    if !origin.is_empty() {
        h.insert("access-control-allow-origin", origin.parse().unwrap());
        h.insert(
            "access-control-allow-methods",
            "POST, OPTIONS".parse().unwrap(),
        );
        h.insert(
            "access-control-allow-headers",
            "authorization, content-type, mcp-protocol-version"
                .parse()
                .unwrap(),
        );
    }
    h.insert("cache-control", "no-store".parse().unwrap());
    h.insert("x-content-type-options", "nosniff".parse().unwrap());
    h.insert("referrer-policy", "no-referrer".parse().unwrap());
    h.insert("content-security-policy","default-src 'self'; connect-src 'self' ws://127.0.0.1:4780; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; object-src 'none'; base-uri 'none'; form-action 'self'".parse().unwrap());
    res
}
async fn asset(uri: Uri) -> Response {
    let path = match uri.path() {
        "/" => "index.html",
        p => p.trim_start_matches('/'),
    };
    let Some(file) = UI.get_file(path) else {
        return StatusCode::NOT_FOUND.into_response();
    };
    let mime = match path.rsplit('.').next().unwrap_or("") {
        "html" => "text/html; charset=utf-8",
        "css" => "text/css",
        "js" | "mjs" => "text/javascript",
        "woff2" => "font/woff2",
        "svg" => "image/svg+xml",
        "png" => "image/png",
        _ => "application/octet-stream",
    };
    ([("content-type", mime)], file.contents()).into_response()
}
async fn execute(
    app: &App,
    slug: &str,
    op: &str,
    token: &str,
    data: Value,
) -> Result<Value, (StatusCode, String)> {
    let permit = app
        .workers
        .clone()
        .try_acquire_owned()
        .map_err(|_| (StatusCode::SERVICE_UNAVAILABLE, "Busy".into()))?;
    app.access
        .lock()
        .unwrap()
        .check(op, token)
        .map_err(|code| {
            (
                code,
                if code == StatusCode::UNAUTHORIZED {
                    "Sign in to this project"
                } else {
                    "Too many attempts. Try again in one minute."
                }
                .into(),
            )
        })?;
    let folder = app
        .projects
        .get(slug)
        .ok_or((
            StatusCode::UNAUTHORIZED,
            "Invalid project or login".to_string(),
        ))?
        .clone();
    let (action, key) = (op.to_string(), token.to_string());
    let root = app.root.clone();
    let res = tokio::task::spawn_blocking(move || {
        let _guard = permit;
        dispatch(&root, &folder, &action, &key, &data)
    })
    .await
    .map_err(|_| {
        (
            StatusCode::INTERNAL_SERVER_ERROR,
            "Workspace unavailable".into(),
        )
    })?;
    let mut access = app.access.lock().unwrap();
    match res {
        Ok(v) => {
            if matches!(op, "login" | "join" | "resume" | "passkey_login_finish") {
                if let Some(t) = v["token"].as_str() {
                    access
                        .sessions
                        .insert(t.to_owned(), Instant::now() + Duration::from_secs(8 * 3600));
                }
            } else if matches!(op, "logout" | "guest_logout" | "change_password") {
                access.sessions.remove(token);
                let _ = logout(token);
            }
            Ok(v)
        }
        Err(_) if matches!(op, "join" | "resume") => Err((
            StatusCode::UNAUTHORIZED,
            "Invite or device access expired, used or revoked.".into(),
        )),
        Err(_) if op == "login" => {
            Err((StatusCode::UNAUTHORIZED, "Invalid project or login".into()))
        }
        Err(e) if e.starts_with("Sign in") || e.starts_with("Session ended") || e.starts_with("Session expired") => {
            access.sessions.remove(token);
            Err((StatusCode::UNAUTHORIZED, e))
        }
        Err(e) if e == "This account is not a member of this project" => Err((StatusCode::FORBIDDEN, e)),
        Err(e) => Err((StatusCode::BAD_REQUEST, e)),
    }
}
fn project(mut params: Params) -> String {
    params.0.remove("project").unwrap_or_else(|| "main".into())
}
fn bearer(headers: &HeaderMap) -> &str {
    headers
        .get("authorization")
        .and_then(|v| v.to_str().ok())
        .and_then(|v| v.strip_prefix("Bearer "))
        .unwrap_or("")
}

async fn mcp(
    State(app): State<App>,
    query: Params,
    headers: HeaderMap,
    Json(message): Json<Value>,
) -> Response {
    let denied = || {
        (
            StatusCode::UNAUTHORIZED,
            [("www-authenticate", "Bearer")],
            Json(json!({"error":"Invalid or expired MCP token"})),
        )
            .into_response()
    };
    let token = bearer(&headers);
    if token.len() > 128 || !(token.starts_with("r_") || token.starts_with("w_")) {
        return denied();
    }
    if headers
        .get("mcp-protocol-version")
        .is_some_and(|v| !v.to_str().is_ok_and(crate::mcp::supported_version))
    {
        return error(StatusCode::BAD_REQUEST, "Unsupported MCP protocol version");
    }
    let Some(folder) = app.projects.get(&project(query)).cloned() else {
        return denied();
    };
    let Ok(permit) = app.workers.clone().try_acquire_owned() else {
        return error(StatusCode::SERVICE_UNAVAILABLE, "Busy");
    };
    let token = token.to_owned();
    let root = app.root.clone();
    match tokio::task::spawn_blocking(move || {
        let _guard = permit;
        crate::mcp::http_reply(&root, &folder, &token, message)
    })
    .await
    {
        Ok(Ok(Some(reply))) => Json(reply).into_response(),
        Ok(Ok(None)) => StatusCode::ACCEPTED.into_response(),
        Ok(Err(_)) => denied(),
        Err(_) => error(StatusCode::INTERNAL_SERVER_ERROR, "Workspace unavailable"),
    }
}

async fn api(
    State(app): State<App>,
    Path(op): Path<String>,
    query: Params,
    headers: HeaderMap,
    Json(data): Json<Value>,
) -> Response {
    let token = bearer(&headers);
    match execute(&app, &project(query), &op, token, data).await {
        Ok(v) => Json(v).into_response(),
        Err((code, e)) => error(code, &e),
    }
}
async fn stream(mut ws: WebSocket, app: App, slug: String) {
    let Ok(Some(Ok(Message::Text(token)))) = timeout(Duration::from_secs(5), ws.recv()).await
    else {
        return;
    };
    let mut last = Value::Null;
    loop {
        match execute(&app, &slug, "version", &token, Value::Null).await {
            Ok(v) if v != last => {
                if ws.send(Message::Text(v.to_string().into())).await.is_err() {
                    return;
                }
                last = v;
            }
            Ok(_) => {}
            Err((StatusCode::SERVICE_UNAVAILABLE, _)) => {}
            Err((StatusCode::UNAUTHORIZED, _)) => {
                let _ = ws
                    .send(Message::Close(Some(axum::extract::ws::CloseFrame {
                        code: 4001,
                        reason: "Session ended".into(),
                    })))
                    .await;
                return;
            }
            Err(_) => return,
        }
        tokio::select! {
            _=sleep(Duration::from_secs(1))=>{},
            msg=ws.recv()=>if !matches!(msg,Some(Ok(Message::Pong(_)))){return},
        }
    }
}
async fn live(State(app): State<App>, params: Params, upgrade: WebSocketUpgrade) -> Response {
    let Ok(permit) = app.sockets.clone().try_acquire_owned() else {
        return StatusCode::SERVICE_UNAVAILABLE.into_response();
    };
    upgrade
        .max_message_size(512)
        .max_frame_size(512)
        .on_upgrade(move |ws| async move {
            let _guard = permit;
            stream(ws, app, project(params)).await
        })
}
fn quick_origin(line: &str) -> Option<&str> {
    line.split_ascii_whitespace().find(|word| {
        word.strip_prefix("https://")
            .and_then(|s| s.strip_suffix(".trycloudflare.com"))
            .is_some_and(|s| {
                !s.is_empty()
                    && s.len() <= 63
                    && s.bytes().all(|c| c.is_ascii_alphanumeric() || c == b'-')
            })
    })
}

async fn tunnel() -> Result<(tokio::process::Child, String), String> {
    use tokio::io::{AsyncBufReadExt, BufReader};
    let mut child = tokio::process::Command::new("cloudflared")
        .args(["tunnel", "--url", LOCAL])
        .stderr(std::process::Stdio::piped())
        .kill_on_drop(true)
        .spawn()
        .map_err(|e| format!("Cannot start cloudflared: {e}"))?;
    let mut lines = BufReader::new(child.stderr.take().unwrap()).lines();
    let url = timeout(Duration::from_secs(45), async {
        while let Some(line) = lines.next_line().await.map_err(|e| e.to_string())? {
            if let Some(url) = quick_origin(&line) {
                return Ok(url.to_owned());
            }
        }
        Err("Cloudflare Tunnel stopped before providing an address.".to_owned())
    })
    .await
    .map_err(|_| "Timed out waiting for Cloudflare Tunnel")??;
    tokio::spawn(async move { while let Ok(Some(_)) = lines.next_line().await {} });
    Ok((child, url))
}

#[test]
fn quick_origin_accepts_only_temporary_https_hosts() {
    let url = "https://example-test.trycloudflare.com";
    assert_eq!(quick_origin(&format!("INF | {url} |")), Some(url));
    for invalid in [
        "https://evil.com/xyz.trycloudflare.com",
        "https://x.trycloudflare.com.bad.org",
        "http://x.trycloudflare.com",
    ] {
        assert!(quick_origin(invalid).is_none())
    }
}

#[tokio::main]
pub async fn run(mut args: impl Iterator<Item = OsString>) -> Result<(), String> {
    let mut quick = false;
    let mut origins = vec![LOCAL.into()];
    let mut projects = HashMap::new();
    let usage =
        "bun run host --project <folder> [--project slug=<folder>] [--origin https://example.org] [--tunnel]";
    while let Some(flag) = args.next() {
        if flag == "--tunnel" {
            quick = true;
            continue;
        }
        let v = args
            .next()
            .and_then(|s| s.into_string().ok())
            .ok_or(usage)?;
        if flag == "--origin" {
            let url = reqwest::Url::parse(&v).map_err(|_| usage)?;
            if url.scheme() != "https" || url.origin().ascii_serialization() != v {
                return Err(usage.into());
            }
            origins.push(v);
        } else if flag == "--project" {
            let (slug, path) = v.split_once('=').unwrap_or(("main", &v));
            if slug.is_empty()
                || slug.len() > 64
                || !slug
                    .bytes()
                    .all(|b| b.is_ascii_alphanumeric() || b"-_".contains(&b))
            {
                return Err(usage.into());
            }
            let folder = PathBuf::from(path)
                .canonicalize()
                .map_err(|_| "Project folder not found")?;
            validate(&folder)?;
            if projects.insert(slug.to_owned(), folder).is_some() {
                return Err("Duplicate project slug".into());
            }
        } else {
            return Err(usage.into());
        }
    }
    if projects.is_empty() {
        return Err(usage.into());
    }
    let root = crate::accounts::installation_root()?;
    serve(root, projects, origins, quick, None, &mut None).await
}

// An independent runtime ensures stopping a desktop host also drops open
// WebSockets, keep-alive connections and the tunnel child.
struct DesktopHost {
    owner: String,
    folder: PathBuf,
    status: Arc<Mutex<Value>>,
    cancel: tokio::sync::oneshot::Sender<()>,
    thread: std::thread::JoinHandle<()>,
}

static DESKTOP: Mutex<Option<DesktopHost>> = Mutex::new(None);

impl DesktopHost {
    fn start(root: PathBuf, folder: PathBuf, owner: String) -> Result<Self, String> {
        validate(&folder)?;
        let (cancel, stop) = tokio::sync::oneshot::channel();
        let status = Arc::new(Mutex::new(json!({"starting":true,"running":false})));
        let shared = status.clone();
        let projects = HashMap::from([("main".into(), folder.clone())]);
        let thread = std::thread::Builder::new()
            .name("probem-host".into())
            .spawn(move || {
                let result = tokio::runtime::Builder::new_current_thread()
                    .enable_all()
                    .build()
                    .map_err(|e| e.to_string())
                    .and_then(|rt| {
                        rt.block_on(async {
                            let mut registration = None;
                            let result = tokio::select! {
                                _ = stop => Ok(()),
                                result = serve(root, projects,vec![LOCAL.into()],true,Some(shared.clone()), &mut registration) => result,
                            };
                            if let Some(url) = registration {
                                let _ = timeout(Duration::from_secs(3), publish::unregister(&url)).await;
                            }
                            result
                        })
                    });
                *shared.lock().unwrap() =
                    json!({"starting":false,"running":false,"error":result.err()});
            })
            .map_err(|e| e.to_string())?;
        Ok(Self {
            owner,
            folder,
            status,
            cancel,
            thread,
        })
    }
    fn stop(self) {
        let _ = self.cancel.send(());
        let _ = self.thread.join();
    }
}
pub fn shutdown() {
    if let Some(server) = DESKTOP.lock().unwrap().take() {
        server.stop()
    }
}
pub fn signed_out(token: &str) {
    let mut slot = DESKTOP.lock().unwrap();
    if slot.as_ref().is_some_and(|h| h.owner == token) {
        slot.take().unwrap().stop();
    }
}
pub fn control(root: PathBuf, folder: PathBuf, op: &str, token: String) -> Result<Value, String> {
    let mut slot = DESKTOP.lock().map_err(|_| "Cannot manage host")?;
    if let Some(server) = slot.as_ref() {
        if server.folder != folder && !server.thread.is_finished() {
            return Ok(json!({"starting":false,"running":false,"other":true}));
        }
        if op == "host_stop" || (op == "host_start" && server.thread.is_finished()) {
            slot.take().unwrap().stop();
        }
    }
    if slot.is_none() && op == "host_start" {
        *slot = Some(DesktopHost::start(root, folder.clone(), token)?)
    }
    if let Some(server) = slot.as_ref().filter(|s| s.folder == folder) {
        return Ok(server.status.lock().unwrap().clone());
    }
    Ok(json!({"starting":false,"running":false}))
}

async fn serve(
    root: PathBuf,
    projects: HashMap<String, PathBuf>,
    mut origins: Vec<String>,
    quick: bool,
    status: Option<Arc<Mutex<Value>>>,
    registration: &mut Option<String>,
) -> Result<(), String> {
    let listener = tokio::net::TcpListener::bind("127.0.0.1:4780")
        .await
        .map_err(|e| e.to_string())?;
    let mut child = if quick {
        let (child, url) = tunnel().await?;
        if status.is_some() {
            *registration = Some(url.clone());
            origins.push(publish::SITE.to_owned());
        } else {
            for slug in projects.keys() {
                println!("Team URL · {url}/?project={slug}");
            }
        }
        origins.push(url);
        Some(child)
    } else {
        None
    };
    for slug in projects.keys() {
        println!("Probem Host · {LOCAL}/?project={slug}");
    }
    let app = Arc::new(Server {
        root,
        projects,
        origins,
        access: Mutex::default(),
        workers: Arc::new(Semaphore::new(4)),
        sockets: Arc::new(Semaphore::new(64)),
    });
    let router = Router::new()
        .route("/api/{op}", post(api))
        .route(
            "/mcp",
            post(mcp).layer(DefaultBodyLimit::max(crate::mcp::MAX_MESSAGE as usize)),
        )
        .route("/live", get(live))
        .fallback(get(asset))
        .layer(DefaultBodyLimit::max(512 * 1024))
        .layer(middleware::from_fn_with_state(app.clone(), guard))
        .with_state(app);
    let serve = async move {
        axum::serve(listener, router)
            .await
            .map_err(|e| e.to_string())
    };
    if let Some(tunnel) = child.as_mut() {
        let refresh = async {
            if let (Some(url), Some(state)) = (registration.as_ref(), status.as_ref()) {
                let pages = publish::register(url).await?;
                publish::wait_for_route(url).await?;
                *state.lock().unwrap() = json!({"starting":false,"running":true,"url":pages});
                loop {
                    sleep(Duration::from_secs(600)).await;
                    publish::register(url).await?;
                }
            }
            std::future::pending::<Result<(), String>>().await
        };
        tokio::select! {
            result=refresh=>result,
            result=serve=>result,
            _=tokio::signal::ctrl_c(),if status.is_none()=>Ok(()),
            _=tunnel.wait()=>Err("Cloudflare Tunnel stopped. Restart to get a new address.".into())
        }
    } else {
        serve.await
    }
}
