use super::local_ci;
use crate::domain::{field, Result};
use serde::Serialize;
use serde_json::{json, Value};
use std::{
    fs::{self, File},
    io::Read,
    path::{Path, PathBuf},
    process::{Command, Stdio},
};

const FILE_LIMIT: u64 = 128 * 1024;
const BYTE_LIMIT: u64 = 16 * 1024 * 1024;
const ENTRY_LIMIT: usize = 12_000;
const MATCH_LIMIT: usize = 2_000;

#[derive(Serialize)]
struct Marker {
    key: String,
    path: String,
    line: usize,
}

fn project(directory: &Path) -> Result<&Path> {
    let root = directory.parent().filter(|root| {
        directory.ends_with(".probem")
            && fs::symlink_metadata(directory).is_ok_and(|meta| meta.is_dir())
            && root
                .canonicalize()
                .is_ok_and(|canonical| canonical == *root)
    });
    root.ok_or_else(|| "Open a local project folder to inspect script mappings.".into())
}

fn source(name: &str) -> bool {
    Path::new(name)
        .extension()
        .and_then(|ext| ext.to_str())
        .is_some_and(|ext| {
            matches!(
                ext,
                "ts" | "tsx"
                    | "js"
                    | "jsx"
                    | "mjs"
                    | "cjs"
                    | "py"
                    | "java"
                    | "rb"
                    | "cs"
                    | "feature"
            )
        })
}

fn discover(root: &Path) -> Result<(Vec<Marker>, bool)> {
    let mut matches = Vec::new();
    let mut dirs = vec![(root.to_path_buf(), 0)];
    let mut entries = 0;
    let mut bytes = 0;
    let mut truncated = false;
    'outer: while let Some((directory, depth)) = dirs.pop() {
        let children = match fs::read_dir(directory) {
            Ok(children) => children,
            Err(_) if depth > 0 => {
                truncated = true;
                continue;
            }
            Err(_) => return Err("Could not read the project folder.".into()),
        };
        // Sorting is only done for the bounded entries that will actually be read.
        let remaining = ENTRY_LIMIT - entries;
        let mut children: Vec<_> = children
            .take(remaining + 1)
            .filter_map(|item| item.ok())
            .collect();
        if children.len() > remaining {
            children.pop();
            truncated = true;
        }
        children.sort_unstable_by_key(|entry| entry.file_name());
        for item in children {
            entries += 1;
            if matches.len() >= MATCH_LIMIT || bytes >= BYTE_LIMIT {
                truncated = true;
                break 'outer;
            }
            let name = item.file_name();
            let Some(name) = name.to_str() else {
                continue;
            };
            if name.starts_with('.') || name.contains(':') || name.chars().any(char::is_control) {
                continue;
            }
            let Ok(kind) = item.file_type() else {
                continue;
            };
            let path = item.path();
            if kind.is_dir() {
                if !matches!(
                    name,
                    "node_modules"
                        | "vendor"
                        | "target"
                        | "dist"
                        | "build"
                        | "coverage"
                        | "test-results"
                        | "playwright-report"
                        | "artifacts"
                ) {
                    if depth < 8 {
                        dirs.push((path, depth + 1));
                    } else {
                        truncated = true;
                    }
                }
            } else if kind.is_file() && source(name) {
                if !path.canonicalize().is_ok_and(|candidate| candidate == path) {
                    continue;
                }
                let limit = FILE_LIMIT.min(BYTE_LIMIT - bytes);
                let Ok(metadata) = item.metadata() else {
                    continue;
                };
                if metadata.len() > limit {
                    truncated = true;
                    continue;
                }
                let mut contents = Vec::new();
                if File::open(&path)
                    .and_then(|file| file.take(limit + 1).read_to_end(&mut contents))
                    .is_err()
                {
                    truncated = true;
                    continue;
                }
                bytes += contents.len() as u64;
                if contents.len() as u64 > limit {
                    truncated = true;
                    continue;
                }
                let Ok(contents) = std::str::from_utf8(&contents) else {
                    continue;
                };
                let Some(relative) = path.strip_prefix(root).ok().and_then(Path::to_str) else {
                    continue;
                };
                for (index, line) in contents.lines().enumerate() {
                    let line = line.trim();
                    let key = [
                        "// probem-key:",
                        "# probem-key:",
                        "// @probem-key:",
                        "# @probem-key:",
                    ]
                    .into_iter()
                    .find_map(|marker| line.strip_prefix(marker))
                    .map(str::trim);
                    if let Some(key) = key.filter(|key| {
                        !key.is_empty() && key.len() <= 512 && !key.chars().any(char::is_control)
                    }) {
                        if matches.len() == MATCH_LIMIT {
                            truncated = true;
                            break 'outer;
                        }
                        matches.push(Marker {
                            key: key.to_owned(),
                            path: relative.to_owned(),
                            line: index + 1,
                        });
                    }
                }
            }
        }
        if entries >= ENTRY_LIMIT && (!dirs.is_empty() || truncated) {
            truncated = true;
            break;
        }
    }
    matches.sort_unstable_by(|a, b| (&a.path, a.line).cmp(&(&b.path, b.line)));
    Ok((matches, truncated))
}

pub(super) fn scan(directory: &Path) -> Result<Value> {
    let root = project(directory)?;
    let (matches, truncated) = discover(root)?;
    let commit = local_ci::inspect(directory)
        .ok()
        .and_then(|info| info.get("commit").cloned());
    Ok(json!({"matches": matches, "truncated": truncated, "commit": commit}))
}

fn checked_marker(root: &Path, data: &Value) -> Result<(PathBuf, usize)> {
    let path = field(data, "path")?;
    let line = data["line"]
        .as_u64()
        .and_then(|line| usize::try_from(line).ok())
        .ok_or("Invalid source line.")?;
    let (matches, _) = discover(root)?;
    if !matches
        .iter()
        .any(|marker| marker.path == path && marker.line == line)
    {
        return Err("Scan the project again and choose a listed script marker.".into());
    }
    let absolute = root.join(path);
    if !absolute
        .canonicalize()
        .is_ok_and(|candidate| candidate == absolute)
        || !fs::symlink_metadata(&absolute).is_ok_and(|metadata| metadata.is_file())
    {
        return Err("The script changed. Scan the project again.".into());
    }
    Ok((absolute, line))
}

pub(super) fn open(directory: &Path, data: &Value) -> Result<Value> {
    let root = project(directory)?;
    let (path, line) = checked_marker(root, data)?;
    let path = path.to_str().ok_or("Choose a UTF-8 script path.")?;
    if path.contains(':') {
        return Err("VS Code source paths cannot contain a colon.".into());
    }
    let mut child = Command::new("code")
        .arg("--goto")
        .arg(format!("{path}:{line}:1"))
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn()
        .map_err(|_| "Could not open VS Code. Check that the code command is installed.")?;
    std::thread::spawn(move || {
        let _ = child.wait();
    });
    Ok(json!("Opened script in VS Code."))
}

#[test]
fn only_local_marker_paths_can_open_in_editor() {
    let project = tempfile::tempdir().unwrap();
    let root = project.path().canonicalize().unwrap();
    let workspace = root.join(".probem");
    fs::create_dir(&workspace).unwrap();
    fs::create_dir(root.join("node_modules")).unwrap();
    fs::write(
        root.join("node_modules/ignored.ts"),
        "// probem-key: hidden",
    )
    .unwrap();
    fs::write(
        root.join("test.spec.ts"),
        "// probem-key: report/key\n\n// probem-key: report/key",
    )
    .unwrap();
    #[cfg(unix)]
    std::os::unix::fs::symlink(root.join("test.spec.ts"), root.join("linked.ts")).unwrap();
    assert_eq!(
        scan(&workspace).unwrap()["matches"],
        json!([
            {"key":"report/key","path":"test.spec.ts","line":1},
            {"key":"report/key","path":"test.spec.ts","line":3}
        ])
    );
    assert!(checked_marker(&root, &json!({"path":"../test.spec.ts","line":1})).is_err());
    assert!(checked_marker(&root, &json!({"path":"test.spec.ts","line":2})).is_err());
    assert!(checked_marker(&root, &json!({"path":"test.spec.ts","line":3})).is_ok());
}
