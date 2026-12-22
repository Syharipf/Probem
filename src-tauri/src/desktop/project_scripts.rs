//! Only trusted local test scripts, after explicit approval on each invocation.
use super::*;
use std::{
    fs,
    io::Read,
    path::{Path, PathBuf},
    process::{Command, Stdio},
    sync::mpsc,
    thread,
    time::Duration,
};

const LIMIT: usize = 64 * 1024;
const MAX_MANIFEST: u64 = 1024 * 1024;

pub(super) fn allowed(name: &str) -> bool {
    name.len() <= 96
        && name
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b":-._".contains(&b))
        && ["test", "e2e"].iter().any(|prefix| {
            name.strip_prefix(prefix).is_some_and(|rest| {
                rest.is_empty() || (rest.len() > 1 && rest.starts_with([':', '-']))
            })
        })
}

fn runtime(folder: &Path, component: &str) -> &'static str {
    // resolve() already matched this relative path against discovered components.
    let depth = if component == "." {
        0
    } else {
        Path::new(component).components().count()
    };
    for dir in folder.ancestors().take(depth + 1) {
        for (lock, name) in [
            ("bun.lock", "bun"),
            ("bun.lockb", "bun"),
            ("pnpm-lock.yaml", "pnpm"),
            ("yarn.lock", "yarn"),
            ("package-lock.json", "npm"),
            ("npm-shrinkwrap.json", "npm"),
        ] {
            if fs::symlink_metadata(dir.join(lock)).is_ok_and(|meta| meta.is_file()) {
                return name;
            }
        }
    }
    "npm"
}

#[derive(PartialEq)]
struct Selection {
    folder: PathBuf,
    manager: &'static str,
    script: String,
    commands: String,
    manifest: Vec<u8>,
    target: Option<(String, String, String)>,
}

fn inspect(folder: PathBuf, component: &str, name: &str) -> Result<Selection> {
    if !allowed(name) {
        return Err("Choose a discovered test script.".into());
    }
    let path = folder.join("package.json");
    if !fs::symlink_metadata(&path).is_ok_and(|m| m.is_file() && m.len() <= MAX_MANIFEST) {
        return Err("A regular package.json up to 1 MiB is required.".into());
    }
    let mut manifest = Vec::new();
    fs::File::open(path)
        .and_then(|file| file.take(MAX_MANIFEST + 1).read_to_end(&mut manifest))
        .map_err(|_| "Cannot read package.json.")?;
    if manifest.len() as u64 > MAX_MANIFEST {
        return Err("Manifest too large.".into());
    }
    let parsed: Value = serde_json::from_slice(&manifest).map_err(|_| "Invalid package.json.")?;
    let scripts = parsed["scripts"]
        .as_object()
        .ok_or("No package scripts found.")?;
    if scripts
        .get(name)
        .and_then(Value::as_str)
        .is_none_or(|s| s.trim().is_empty())
    {
        return Err("Test script missing. Refresh the repository.".into());
    }
    let mut commands = String::new();
    for key in [format!("pre{name}"), name.to_owned(), format!("post{name}")] {
        if let Some(command) = scripts.get(&key).and_then(Value::as_str) {
            if command.len() > 2048 {
                return Err("Script is too long to review safely.".into());
            }
            commands.push_str(&format!("{key}: {command:?}\n"));
        }
    }
    Ok(Selection {
        manager: runtime(&folder, component),
        folder,
        script: name.to_owned(),
        commands,
        manifest,
        target: None,
    })
}

impl Selection {
    fn argv(&self) -> Vec<&str> {
        let mut args = vec![self.manager, "run"];
        if self.manager == "bun" {
            args.push("--no-install");
        }
        args.push(self.script.as_str());
        args
    }
}
fn capture(mut pipe: impl Read + Send + 'static, tx: mpsc::SyncSender<(Vec<u8>, bool)>) {
    thread::spawn(move || {
        let mut bytes = Vec::new();
        let mut buf = [0; 4096];
        let mut truncated = false;
        loop {
            match pipe.read(&mut buf) {
                Ok(0) => break,
                Ok(n) => {
                    let count = n.min(LIMIT - bytes.len());
                    bytes.extend_from_slice(&buf[..count]);
                    truncated |= count < n;
                }
                Err(_) => {
                    truncated = true;
                    break;
                }
            }
        }
        let _ = tx.send((bytes, truncated));
    });
}

fn execute(selection: Selection, seconds: u64) -> Result<Value> {
    // A fixed executable receives separate argv entries. Never interpolate form
    // data into a shell command. GNU timeout manages the child process group.
    let mut command = Command::new("/usr/bin/timeout");
    if let Some((profile, base, api)) = &selection.target {
        command
            .env("PROBEM_TARGET", profile)
            .env("BASE_URL", base)
            .env("API_URL", api);
    }
    let mut child = command
        .args(["--kill-after=2", &seconds.to_string()])
        .args(selection.argv())
        .current_dir(selection.folder)
        .env_remove("PROBEM_MCP_TOKEN")
        .env("CI", "1")
        .env("NO_COLOR", "1")
        .env("npm_config_offline", "true")
        .env("npm_config_yes", "false")
        .env("YARN_ENABLE_NETWORK", "0")
        .env("COREPACK_ENABLE_NETWORK", "0")
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|_| "Cannot start GNU timeout. Local test scripts require Linux.")?;
    let (tx, rx) = mpsc::sync_channel(2);
    capture(child.stdout.take().expect("piped stdout"), tx.clone());
    capture(child.stderr.take().expect("piped stderr"), tx);
    let status = child
        .wait()
        .map_err(|_| "Could not collect test results.")?;
    let mut output = Vec::new();
    let mut truncated = false;
    for _ in 0..2 {
        let Ok((bytes, cut)) = rx.recv_timeout(Duration::from_secs(1)) else {
            truncated = true;
            break;
        };
        if !output.is_empty() && !bytes.is_empty() && output.len() < LIMIT {
            output.push(b'\n');
        }
        let count = bytes.len().min(LIMIT - output.len());
        output.extend_from_slice(&bytes[..count]);
        truncated |= cut || count < bytes.len();
    }
    let timed_out = matches!(status.code(), Some(124 | 137)) || status.code().is_none();
    let output = String::from_utf8_lossy(&output)
        .chars()
        .filter(|c| !c.is_control() || matches!(c, '\n' | '\t'))
        .collect::<String>();
    Ok(
        json!({"success":status.success(),"exitCode":status.code(),"timedOut":timed_out,"truncated":truncated,"output":output}),
    )
}

pub(super) async fn run(
    app: &tauri::AppHandle,
    root: &Path,
    project: &str,
    data: &Value,
) -> Result<Value> {
    let id = field(data, "id")?;
    let component = field(data, "component")?;
    let name = field(data, "script")?;
    let selection = || {
        let config = super::repositories::run_config(root, project, id, &data["config"])?;
        let mut selected = inspect(
            super::repositories::resolve(root, project, id, component)?,
            component,
            name,
        )?;
        if config["mode"] == "qa" {
            let profile = field(&config, "active")?;
            let base = config[profile]["base"].as_str().unwrap_or_default();
            let api = config[profile]["api"].as_str().unwrap_or_default();
            selected.commands = format!(
                "QA target: {}\nBASE_URL: {base:?}\nAPI_URL: {api:?}\n\n{}",
                profile.to_uppercase(),
                selected.commands
            );
            selected.target = Some((profile.into(), base.into(), api.into()));
        }
        Ok::<_, String>(selected)
    };
    let approved = selection()?;
    let prompt=format!("Run this test script on your computer?\n\nOnly continue if you trust this repository, its dependencies and all hooks. This is not sandboxed. Scripts can access local files, credentials and the network. Output may contain sensitive data.\n\nFolder: {:?}\nCommand: {}\n\n{}\nTime limit: 120 seconds.",approved.folder,approved.argv().join(" "),approved.commands);
    let dialog = app
        .dialog()
        .message(prompt)
        .title("Confirm local test run")
        .buttons(tauri_plugin_dialog::MessageDialogButtons::OkCancel);
    if !tauri::async_runtime::spawn_blocking(move || dialog.blocking_show())
        .await
        .map_err(|_| "Cannot open confirmation.")?
    {
        return Ok(Value::Null);
    }
    if approved != selection()? {
        return Err("Project changed during confirmation. Refresh and try again.".into());
    }
    tauri::async_runtime::spawn_blocking(move || execute(approved, 120))
        .await
        .map_err(|_| "Cannot execute test script.")?
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn only_known_test_scripts() {
        for name in ["test", "test:unit", "test-e2e", "e2e", "e2e:smoke"] {
            assert!(allowed(name))
        }
        for name in [
            "pretest",
            "test --all",
            "test;true",
            "--test",
            "test:",
            "test\n",
            "deploy",
            "test:*",
        ] {
            assert!(!allowed(name))
        }
        let dir = tempfile::tempdir().unwrap();
        let folder = dir.path();
        let path = folder.join("package.json");
        fs::write(
            &path,
            r#"{"scripts":{"pretest":"echo pre","test":"echo ok","posttest":"echo post"}}"#,
        )
        .unwrap();
        let selected = inspect(folder.into(), ".", "test").unwrap();
        assert!(selected.commands.contains("echo pre") && selected.commands.contains("echo post"));
        assert!(inspect(folder.into(), ".", "test:missing").is_err());
        fs::write(folder.join("bun.lock"), "").unwrap();
        assert!(selected != inspect(folder.into(), ".", "test").unwrap());
        #[cfg(unix)]
        {
            fs::rename(&path, folder.join("outside")).unwrap();
            std::os::unix::fs::symlink("outside", &path).unwrap();
            assert!(inspect(folder.into(), ".", "test").is_err());
        }
    }
    #[test]
    fn nearest_lockfile_stops_at_repository_root() {
        let dir = tempfile::tempdir().unwrap();
        let repo = dir.path().join("repo");
        let sub = repo.join("apps/ui");
        fs::create_dir_all(&sub).unwrap();
        fs::write(dir.path().join("yarn.lock"), "").unwrap();
        assert_eq!(runtime(&sub, "apps/ui"), "npm");
        fs::write(repo.join("pnpm-lock.yaml"), "").unwrap();
        assert_eq!(runtime(&sub, "apps/ui"), "pnpm");
        fs::write(repo.join("apps/bun.lock"), "").unwrap();
        fs::write(
            sub.join("package.json"),
            r#"{"scripts":{"test":"echo ok"}}"#,
        )
        .unwrap();
        let selected = inspect(sub.clone(), "apps/ui", "test").unwrap();
        assert_eq!(selected.argv(), ["bun", "run", "--no-install", "test"]);
        fs::write(sub.join("package-lock.json"), "").unwrap();
        assert_eq!(runtime(&sub, "apps/ui"), "npm");
    }

    #[cfg(target_os = "linux")]
    #[test]
    fn bounded_local_process() {
        if !Path::new("/usr/bin/npm").is_file() || !Path::new("/usr/bin/timeout").is_file() {
            return;
        }
        let dir = tempfile::tempdir().unwrap();
        let run = |command: &str, seconds| {
            fs::write(
                dir.path().join("package.json"),
                json!({"scripts":{"test":command}}).to_string(),
            )
            .unwrap();
            execute(inspect(dir.path().into(), ".", "test").unwrap(), seconds).unwrap()
        };
        fs::write(
            dir.path().join("package.json"),
            r#"{"scripts":{"test:api":"echo $PROBEM_TARGET,$BASE_URL,$API_URL"}}"#,
        )
        .unwrap();
        let mut script = inspect(dir.path().into(), ".", "test:api").unwrap();
        script.target = Some((
            "staging".into(),
            "https://example.org".into(),
            "https://api.example.org".into(),
        ));
        let result = execute(script, 15).unwrap();
        assert_eq!(result["success"], true);
        assert!(result["output"]
            .as_str()
            .unwrap()
            .contains("staging,https://example.org,https://api.example.org"));
        let ok = run("node -e \"console.log('A'.repeat(100000))\"", 15);
        assert_eq!(ok["success"], true);
        assert_eq!(ok["truncated"], true);
        assert_eq!(ok["output"].as_str().unwrap().len(), LIMIT);
        assert_eq!(run("exit 7", 15)["success"], false);
        assert_eq!(run("sleep 20", 1)["timedOut"], true);
    }
}
