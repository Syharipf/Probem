//! Run a pinned suite in an isolated local container.
mod profiles;
pub use profiles::{images, pin, status, unpin};
type Progress = Option<tauri::ipc::Channel<String>>;
use std::{
    collections::HashMap,
    io::{BufRead, BufReader, Read},
    process::{Command, Stdio},
    sync::{
        atomic::{AtomicBool, Ordering},
        Arc, LazyLock, Mutex,
    },
    thread,
    time::{Duration, Instant},
};

type Stop = Arc<AtomicBool>;
static ACTIVE: LazyLock<Mutex<HashMap<String, Stop>>> = LazyLock::new(Default::default);
const LIMIT: usize = 4 * 1024 * 1024;
const LOG_LIMIT: u64 = 32 * 1024;
const UNAVAILABLE: &str = "Runner unavailable or not provisioned for this project.";
const CANCELLED: &str = "Cancelled";
const QUARANTINE: &str = "Shutdown unverified. Output discarded. Check local Podman containers.";

pub fn cancel(project: &str) -> Result<(), String> {
    let active = ACTIVE.lock().map_err(|_| UNAVAILABLE)?;
    active
        .get(project)
        .ok_or("No active run.")?
        .store(true, Ordering::Release);
    Ok(())
}

fn profile_format(project: &str, profile: &str) -> Result<&'static str, String> {
    if !crate::projects::valid_id(project) {
        return Err("Unknown project.".into());
    }
    adapter(profile).map(|(_, format)| format)
}

pub(crate) fn adapter(profile: &str) -> Result<(&'static str, &'static str), String> {
    match profile {
        "playwright" => Ok(("Playwright", "pw")),
        "jmeter" => Ok(("JMeter", "csv")),
        "cypress" => Ok(("Cypress", "cypress")),
        "selenium" => Ok(("Selenium", "selenium")),
        "newman" => Ok(("Newman", "newman")),
        "k6" => Ok(("k6", "k6")),
        "axe" => Ok(("axe-core", "axe")),
        "lighthouse" => Ok(("Lighthouse", "lighthouse")),
        _ => Err("Unapproved project or profile.".into()),
    }
}

pub async fn run(
    root: &std::path::Path,
    project: String,
    profile: String,
    progress: Progress,
    role: String,
    selected_keys: Vec<String>,
) -> Result<(String, String), String> {
    crate::projects::require_member(root, &project)?;
    let format = profile_format(&project, &profile)?;
    let stop = Stop::default();
    {
        let mut active = ACTIVE.lock().map_err(|_| UNAVAILABLE)?;
        if active.contains_key(&project) {
            return Err("Runner busy for this project.".into());
        }
        active.insert(project.clone(), stop.clone());
    }
    // The worker owns deregistration even if the originating view is closed.
    tauri::async_runtime::spawn_blocking(move || {
        let result = execute(&project, &profile, &stop, &role, progress, selected_keys);
        let mut active = ACTIVE.lock().map_err(|_| UNAVAILABLE)?;
        active.remove(&project);
        if stop.load(Ordering::Acquire)
            && result.as_ref().err().map(String::as_str) != Some(QUARANTINE)
        {
            return Err(CANCELLED.into());
        }
        result.map(|text| (format.to_string(), text))
    })
    .await
    .map_err(|_| UNAVAILABLE)?
}

fn podman(bounded_cleanup: bool) -> Command {
    let mut cmd = if bounded_cleanup {
        let mut timeout = Command::new("/usr/bin/timeout");
        timeout.args(["-k", "1", "5", "/usr/bin/podman"]);
        timeout
    } else {
        Command::new("/usr/bin/podman")
    };
    cmd.env_clear().env("PATH", "/usr/bin:/bin");
    for key in ["HOME", "XDG_RUNTIME_DIR", "DBUS_SESSION_BUS_ADDRESS"] {
        if let Some(value) = std::env::var_os(key) {
            cmd.env(key, value);
        }
    }
    cmd.arg("--remote=false")
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null());
    cmd
}

fn cleanup(name: &str) -> bool {
    // Require an explicit "does not exist" exit code. Runtime errors do not count.
    let check = |args: &[&str]| {
        podman(true)
            .args(args)
            .arg(name)
            .status()
            .ok()
            .and_then(|s| s.code())
    };
    check(&["rm", "--force", "--ignore", "--time", "1"]);
    check(&["container", "exists"]) == Some(1)
}

fn read_output(stream: impl Read) -> Result<String, String> {
    let mut buf = Vec::new();
    stream
        .take((LIMIT + 1) as u64)
        .read_to_end(&mut buf)
        .map_err(|_| "Failed to read report.")?;
    if buf.is_empty() || buf.len() > LIMIT {
        return Err("Empty or oversized report.".into());
    }
    String::from_utf8(buf).map_err(|_| "Invalid report encoding.".into())
}

fn forward_stderr(stderr: impl Read, progress: Progress) {
    let mut reader = BufReader::new(stderr);
    let mut line = Vec::new();
    let mut used = 0u64;
    while used < LOG_LIMIT {
        line.clear();
        let mut bounded = (&mut reader).take((LOG_LIMIT - used).min(1024));
        let Ok(count) = bounded.read_until(b'\n', &mut line) else { return };
        if count == 0 { return; }
        used += count as u64;
        if line.last() != Some(&b'\n') && count == 1024 {
            if let Some(channel) = &progress { let _ = channel.send("Runner log contains a long line. Remaining output hidden.".into()); }
            let _ = std::io::copy(&mut reader, &mut std::io::sink());
            return;
        }
        if let Some(channel) = &progress {
            let value: String = String::from_utf8_lossy(&line).chars().filter(|ch| !ch.is_control()).collect();
            let safe = crate::domain::evidence::safe_text(&value);
            if !safe.is_empty() { let _ = channel.send(safe); }
        }
    }
    if let Some(channel) = &progress { let _ = channel.send("Runner log reached 32 KiB.".into()); }
    let _ = std::io::copy(&mut reader, &mut std::io::sink());
}

fn execute(
    project: &str,
    profile: &str,
    stop: &Stop,
    role: &str,
    progress: Progress,
    selected_keys: Vec<String>,
) -> Result<String, String> {
    let report = |message: &str| {
        if let Some(channel) = &progress {
            let _ = channel.send(message.to_owned());
        }
    };
    report("Checking pinned image");
    let id = profiles::image(project, profile, role)?;
    let mut selection = Vec::new();
    if !selected_keys.is_empty() {
        if !profiles::supports_case_selection(&id) { return Err("The pinned image runs its full suite. Select a case-aware image for targeted execution.".into()); }
        selection.extend(["--env".to_owned(), format!("PROBEM_CASE_KEYS={}", serde_json::json!(selected_keys))]);
    }
    let nonce = std::fs::read_to_string("/proc/sys/kernel/random/uuid").map_err(|_| UNAVAILABLE)?;
    let name = format!("axiom-{project}-{}", nonce.trim());
    if stop.load(Ordering::Acquire) {
        return Err(CANCELLED.into());
    }
    report("Starting isolated container");
    let mut child = podman(false)
        .args([
            "run",
            "--name",
            &name,
            "--pull=never",
            "--network=none",
            "--http-proxy=false",
            "--read-only",
            "--read-only-tmpfs=false",
            "--image-volume=ignore",
            "--no-healthcheck",
            "--tmpfs=/tmp:rw,nosuid,nodev,noexec,size=768m",
            "--shm-size=128m",
            "--cap-drop=all",
            "--security-opt=no-new-privileges",
            "--user=65534:65534",
            "--log-driver=none",
            "--memory=2g",
            "--memory-swap=2g",
            "--cpus=2",
            // Cypress starts a browser and multiple worker pools in the same container.
            if profile == "cypress" {
                "--pids-limit=512"
            } else {
                "--pids-limit=256"
            },
            "--timeout=900",
            "--rm",
        ])
        .args(selection)
        .arg(&id)
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|_| UNAVAILABLE)?;
    let stdout = child.stdout.take().expect("piped stdout");
    let stderr = child.stderr.take().expect("piped stderr");
    let log_progress = progress.clone();
    thread::spawn(move || forward_stderr(stderr, log_progress));
    let (tx, rx) = std::sync::mpsc::channel();
    thread::spawn(move || {
        let _ = tx.send(read_output(stdout));
    });
    report("Waiting for suite results");
    let start = Instant::now();
    let mut output = None;
    let result = loop {
        if stop.load(Ordering::Acquire) {
            break Err(CANCELLED.into());
        }
        if start.elapsed() >= Duration::from_secs(900) {
            break Err("Runner timed out.".into());
        }
        if let Ok(data) = rx.try_recv() {
            if data.is_err() {
                break data;
            }
            output = Some(data);
        }
        match child.try_wait() {
            Ok(Some(status)) if status.success() => {
                break output.unwrap_or_else(|| {
                    rx.recv_timeout(Duration::from_secs(2))
                        .unwrap_or_else(|_| Err("Incomplete report.".into()))
                })
            }
            Ok(None) => thread::sleep(Duration::from_millis(80)),
            _ => break Err("Runner failed. Check image and runtime limits.".into()),
        }
    };
    let _ = child.kill();
    let _ = child.wait();
    report("Verifying container cleanup");
    if !cleanup(&name) {
        return Err(QUARANTINE.into());
    }
    if result.is_ok() {
        report("Report received · checking results");
    }
    result
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn restricted_profiles() {
        assert!(profile_format("../P1", "jmeter").is_err());
        assert!(profile_format("P1", "--privileged").is_err());
        assert!(profile_format("P1", "zap").is_err());
        for name in ["cypress", "selenium", "newman", "k6", "axe", "lighthouse"] {
            assert_eq!(profile_format("P1", name).unwrap(), name);
        }
        assert_eq!(profile_format("P2", "playwright").unwrap(), "pw");
        assert_eq!(profile_format("P1", "jmeter").unwrap(), "csv");
    }
    #[test]
    fn output_bounds() {
        assert!(read_output(&b""[..]).is_err());
        assert!(read_output(&[255][..]).is_err());
        assert!(read_output(std::io::repeat(65)).is_err());
        assert_eq!(read_output(&b"{}"[..]).unwrap(), "{}");
    }
    #[test]
    fn scoped_stop() {
        let flag = Stop::default();
        ACTIVE.lock().unwrap().insert("test".into(), flag.clone());
        assert!(cancel("other").is_err());
        assert!(!flag.load(Ordering::Acquire));
        cancel("test").unwrap();
        assert!(flag.load(Ordering::Acquire));
        ACTIVE.lock().unwrap().remove("test");
        assert!(cancel("test").is_err());
    }
}
