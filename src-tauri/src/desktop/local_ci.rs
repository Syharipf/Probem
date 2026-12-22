//! Inspect local repository metadata only. Never parse workflow bodies, remotes,
//! Git config or linked worktree paths supplied by a project.
use serde_json::{json, Value};
use std::{fs, io::Read, path::Path};

fn regular(path: &Path) -> bool {
    fs::symlink_metadata(path).is_ok_and(|meta| meta.is_file())
}
fn directory(path: &Path) -> bool {
    fs::symlink_metadata(path).is_ok_and(|meta| meta.is_dir())
}

fn text(path: &Path, limit: u64) -> Option<String> {
    if !regular(path) {
        return None;
    }
    let mut raw = String::new();
    fs::File::open(path)
        .ok()?
        .take(limit + 1)
        .read_to_string(&mut raw)
        .ok()?;
    (raw.len() as u64 <= limit).then_some(raw)
}

fn hash(value: &str) -> Option<String> {
    let id = value.trim();
    (matches!(id.len(), 40 | 64) && id.bytes().all(|b| b.is_ascii_hexdigit()))
        .then(|| id.to_ascii_lowercase())
}

fn safe_name(name: &str) -> bool {
    !name.is_empty()
        && !name.starts_with('.')
        && !name.ends_with('.')
        && !name.contains("..")
        && name
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'.' | b'_' | b'-'))
}

fn head(git: &Path) -> (Option<String>, Option<String>) {
    if !directory(git) {
        return (None, None);
    }
    let Some(raw) = text(&git.join("HEAD"), 512) else {
        return (None, None);
    };
    let Some(reference) = raw.trim().strip_prefix("ref: ") else {
        return (None, hash(&raw));
    };
    let Some(branch) = reference
        .strip_prefix("refs/heads/")
        .filter(|b| b.split('/').all(safe_name))
    else {
        return (None, None);
    };
    let branch = Some(branch.to_owned());
    let mut path = git.to_owned();
    let mut components = reference.split('/').peekable();
    while let Some(component) = components.next() {
        path.push(component);
        if components.peek().is_some() && !directory(&path) {
            break;
        }
    }
    if path == git.join(reference) && fs::symlink_metadata(&path).is_ok() {
        return (branch, text(&path, 128).and_then(|id| hash(&id)));
    }
    let packed = text(&git.join("packed-refs"), 1024 * 1024).and_then(|refs| {
        refs.lines().find_map(|line| {
            let (id, name) = line.split_once(' ')?;
            (name == reference).then(|| hash(id)).flatten()
        })
    });
    (branch, packed)
}

pub(super) fn inspect(data: &Path) -> Result<Value, String> {
    let root = data
        .parent()
        .filter(|root| {
            data.ends_with(".probem")
                && directory(data)
                && root
                    .canonicalize()
                    .is_ok_and(|canonical| canonical == *root)
        })
        .ok_or("Open a local project folder to inspect CI workflows.")?;
    let mut paths = Vec::new();
    let github = root.join(".github");
    let workflows = github.join("workflows");
    let mut truncated = false;
    if directory(&github) && directory(&workflows) {
        let files =
            fs::read_dir(&workflows).map_err(|_| "Cannot read the local workflows directory.")?;
        for (index, entry) in files.enumerate() {
            if index >= 1024 || paths.len() >= 100 {
                truncated = true;
                break;
            }
            let entry = entry.map_err(|_| "Cannot inspect a local workflow.")?;
            let Ok(name) = entry.file_name().into_string() else {
                continue;
            };
            if name.len() <= 200
                && safe_name(&name)
                && (name.ends_with(".yml") || name.ends_with(".yaml"))
                && regular(&entry.path())
            {
                paths.push(format!(".github/workflows/{name}"));
            }
        }
        paths.sort();
    }
    if regular(&root.join(".gitlab-ci.yml")) {
        paths.push(".gitlab-ci.yml".into())
    }
    let (branch, commit) = head(&root.join(".git"));
    Ok(json!({"branch":branch,"commit":commit,"paths":paths,"truncated":truncated}))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn local_metadata_only() {
        let temp = tempfile::tempdir().unwrap();
        let root = temp.path().canonicalize().unwrap();
        let data = root.join(".probem");
        fs::create_dir(&data).unwrap();
        assert!(inspect(&root).is_err());
        let git = root.join(".git");
        fs::create_dir_all(git.join("refs/heads")).unwrap();
        let id = "a".repeat(40);
        fs::write(git.join("HEAD"), "ref: refs/heads/main\n").unwrap();
        fs::write(git.join("packed-refs"), format!("{id} refs/heads/main\n")).unwrap();
        fs::create_dir_all(root.join(".github/workflows")).unwrap();
        for filename in [
            ".github/workflows/test.yaml",
            ".gitlab-ci.yml",
            ".github/workflows/other.txt",
        ] {
            fs::write(root.join(filename), "secret").unwrap();
        }
        let report = inspect(&data).unwrap();
        assert_eq!(
            report["paths"],
            json!([".github/workflows/test.yaml", ".gitlab-ci.yml"])
        );
        assert_eq!(report["branch"], "main");
        assert_eq!(report["commit"], id);
        assert!(!report.to_string().contains("secret"));
        let long = "b".repeat(64);
        fs::write(git.join("refs/heads/main"), &long).unwrap();
        assert_eq!(head(&git).1, Some(long));
        fs::write(git.join("HEAD"), &id).unwrap();
        assert_eq!(head(&git), (None, Some(id)));
        fs::write(git.join("HEAD"), "ref: refs/heads/../../outside").unwrap();
        assert_eq!(head(&git), (None, None));
    }

    #[cfg(unix)]
    #[test]
    fn skips_linked_files_and_directories() {
        use std::os::unix::fs::symlink;
        let temp = tempfile::tempdir().unwrap();
        let root = temp.path().canonicalize().unwrap();
        let data = root.join(".probem");
        fs::create_dir(&data).unwrap();
        fs::create_dir(root.join(".git")).unwrap();
        fs::write(root.join("HEAD"), "a".repeat(40)).unwrap();
        symlink(root.join("HEAD"), root.join(".git/HEAD")).unwrap();
        symlink(root.join("HEAD"), root.join(".gitlab-ci.yml")).unwrap();
        fs::create_dir(root.join("workflows")).unwrap();
        fs::write(root.join("workflows/check.yml"), "x").unwrap();
        symlink(&root, root.join(".github")).unwrap();
        let report = inspect(&data).unwrap();
        assert!(report["commit"].is_null());
        assert_eq!(report["paths"], json!([]));
    }
}
