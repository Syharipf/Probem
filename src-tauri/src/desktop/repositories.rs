//! Folder grants live exclusively in the desktop catalog, never in portable project data.
use super::project_scripts;
use crate::{
    domain::{field, Result},
    projects::catalog,
};
use rusqlite::{params, Connection, TransactionBehavior};
use serde_json::{json, Value};
use std::{
    fs,
    io::Read,
    path::{Path, PathBuf},
};
use tauri_plugin_dialog::DialogExt;

fn sql(_: rusqlite::Error) -> String {
    "Cannot access local repository links".into()
}

fn links(root: &Path) -> Result<Connection> {
    let db = catalog(root)?;
    db.execute_batch("CREATE TABLE IF NOT EXISTS repository_links(project TEXT NOT NULL REFERENCES projects(id), id TEXT PRIMARY KEY, path TEXT NOT NULL, UNIQUE(project,path))").map_err(sql)?;
    db.execute_batch("CREATE TABLE IF NOT EXISTS repository_config(project TEXT PRIMARY KEY REFERENCES projects(id) ON DELETE CASCADE, settings TEXT NOT NULL)").map_err(sql)?;
    Ok(db)
}

fn validate_config(config: &Value) -> Result<()> {
    let mode = field(config, "mode")?;
    let active = field(config, "active")?;
    if !matches!(mode, "single" | "linked" | "qa")
        || !matches!(active, "local" | "staging" | "production")
    {
        return Err("Choose a repository mode and target.".into());
    }
    for profile in ["local", "staging", "production"] {
        let mut filled = false;
        for key in ["base", "api"] {
            let value = config[profile][key]
                .as_str()
                .ok_or("Missing target field")?;
            if value.is_empty() {
                continue;
            }
            filled = true;
            let error =
                "Use HTTP or HTTPS URLs without credentials, query parameters or fragments.";
            let url = reqwest::Url::parse(value).map_err(|_| error)?;
            if value.len() > 2048
                || value.contains(|c: char| c.is_whitespace() || c.is_control() || c == '\\')
                || !value.starts_with("https://") && !value.starts_with("http://")
                || !url.has_host()
                || !url.username().is_empty()
                || url.password().is_some()
                || url.query().is_some()
                || url.fragment().is_some()
            {
                return Err(error.into());
            }
        }
        if mode == "qa" && active == profile && !filled {
            return Err("Set a base URL or API URL for the selected QA target.".into());
        }
    }
    Ok(())
}

fn config(db: &Connection, project: &str) -> Result<Value> {
    use rusqlite::OptionalExtension;
    let raw: Option<String> = db
        .query_row(
            "SELECT settings FROM repository_config WHERE project=?",
            [project],
            |row| row.get(0),
        )
        .optional()
        .map_err(sql)?;
    let empty = json!({"base":"","api":""});
    let value = match raw {
        Some(raw) => serde_json::from_str(&raw).map_err(|_| "Invalid repository settings")?,
        None => {
            json!({"mode":"linked","active":"local","local":empty,"staging":empty,"production":empty})
        }
    };
    validate_config(&value)?;
    Ok(value)
}

fn save_config(db: &Connection, project: &str, value: &Value) -> Result<()> {
    validate_config(value)?;
    if value["mode"] != "linked" && !paths(db, project)?.iter().any(|(id, _)| id == "root") {
        return Err("Open the repository with Open Folder first.".into());
    }
    db.execute("INSERT INTO repository_config(project,settings) VALUES(?,?) ON CONFLICT(project) DO UPDATE SET settings=excluded.settings",params![project,value.to_string()]).map_err(sql)?;
    Ok(())
}

pub(super) fn run_config(root: &Path, project: &str, id: &str, expected: &Value) -> Result<Value> {
    let current = config(&links(root)?, project)?;
    if &current != expected || (current["mode"] != "linked" && id != "root") {
        return Err("Repository or target changed. Refresh before running.".into());
    }
    Ok(current)
}

fn paths(db: &Connection, project: &str) -> Result<Vec<(String, String)>> {
    let mut stmt=db.prepare("SELECT 'root', folder FROM projects WHERE id=?1 AND folder IS NOT NULL UNION ALL SELECT id,path FROM repository_links WHERE project=?1 ORDER BY 2").map_err(sql)?;
    let rows = stmt
        .query_map([project], |r| Ok((r.get(0)?, r.get(1)?)))
        .map_err(sql)?;
    rows.collect::<rusqlite::Result<_>>().map_err(sql)
}

fn link(db: &mut Connection, project: &str, root: &Path, path: &Path) -> Result<()> {
    let path = path
        .canonicalize()
        .map_err(|_| "Cannot access repository")?;
    if !path.is_dir()
        || path.parent().is_none()
        || path.starts_with(root)
        || path.iter().any(|part| part == ".probem")
    {
        return Err("Choose a local source folder outside application storage".into());
    }
    let path = path.to_str().ok_or("Use a UTF-8 folder path")?;
    let tx = db
        .transaction_with_behavior(TransactionBehavior::Immediate)
        .map_err(sql)?;
    let current = paths(&tx, project)?;
    if current.iter().any(|(_, p)| p == path) {
        return Ok(());
    }
    if current.iter().filter(|(id, _)| id != "root").count() >= 20 {
        return Err("Up to 20 linked repositories per project".into());
    }
    tx.execute(
        "INSERT INTO repository_links(project,id,path) VALUES(?,?,?)",
        params![project, uuid::Uuid::new_v4().to_string(), path],
    )
    .map_err(sql)?;
    tx.commit().map_err(sql)
}

fn unlink(db: &Connection, project: &str, id: &str) -> Result<()> {
    if db
        .execute(
            "DELETE FROM repository_links WHERE project=? AND id=?",
            params![project, id],
        )
        .map_err(sql)?
        != 1
    {
        return Err("Unknown repository link".into());
    }
    Ok(())
}

fn available(path: &Path) -> bool {
    path.is_absolute() && path.is_dir() && path.canonicalize().as_deref().ok() == Some(path)
}
fn regular(path: &Path) -> bool {
    path.symlink_metadata().is_ok_and(|meta| meta.is_file())
}
fn scripts(dir: &Path) -> Option<Vec<String>> {
    let path = dir.join("package.json");
    if !regular(&path) || path.canonicalize().ok().as_ref() != Some(&path) {
        return None;
    }
    let mut raw = Vec::new();
    fs::File::open(path)
        .ok()?
        .take(1048577)
        .read_to_end(&mut raw)
        .ok()?;
    if raw.len() > 1048576 {
        return None;
    }
    let package: Value = serde_json::from_slice(&raw).ok()?;
    Some(
        package["scripts"]
            .as_object()?
            .iter()
            .filter(|(k, v)| project_scripts::allowed(k) && v.is_string())
            .take(100)
            .map(|(k, _)| k.clone())
            .collect(),
    )
}

fn components(root: &Path) -> Vec<String> {
    let mut found = vec![".".into()];
    let mut pending = std::collections::VecDeque::from([(root.to_owned(), 0)]);
    let mut budget = 1000;
    while let Some((dir, depth)) = pending.pop_front() {
        let Ok(entries) = fs::read_dir(dir) else {
            continue;
        };
        for entry in entries.take(budget) {
            budget -= 1;
            let Ok(entry) = entry else { continue };
            let name = entry.file_name();
            let Some(name) = name.to_str() else { continue };
            if name.starts_with('.')
                || matches!(
                    name,
                    "node_modules"
                        | "target"
                        | "vendor"
                        | "dist"
                        | "build"
                        | "coverage"
                        | "venv"
                        | "__pycache__"
                )
                || !entry.file_type().is_ok_and(|t| t.is_dir())
            {
                continue;
            }
            let path = entry.path();
            if !available(&path) {
                continue;
            }
            if [
                "package.json",
                "Cargo.toml",
                "go.mod",
                "pyproject.toml",
                "pom.xml",
                "build.gradle",
                "build.gradle.kts",
                "composer.json",
            ]
            .iter()
            .any(|file| regular(&path.join(file)))
            {
                found.push(
                    path.strip_prefix(root)
                        .unwrap()
                        .to_string_lossy()
                        .into_owned(),
                );
                if found.len() == 100 {
                    return found;
                }
            }
            if depth < 2 {
                pending.push_back((path, depth + 1));
            }
        }
        if budget == 0 {
            break;
        }
    }
    found
}

pub(super) fn resolve(root: &Path, project: &str, id: &str, component: &str) -> Result<PathBuf> {
    let (_, folder) = paths(&links(root)?, project)?
        .into_iter()
        .find(|(key, _)| key == id)
        .ok_or("Unknown repository")?;
    let dir = PathBuf::from(folder);
    if available(&dir) && components(&dir).iter().any(|p| p == component) {
        let selected = if component == "." {
            dir
        } else {
            dir.join(component)
        };
        if available(&selected) {
            return Ok(selected);
        }
    }
    Err("Repository component unavailable".into())
}

fn list(db: &Connection, project: &str) -> Result<Value> {
    let mut repos = Vec::new();
    let linked = config(db, project)?["mode"] == "linked";
    for (id, path) in paths(db, project)? {
        if !linked && id != "root" {
            continue;
        }
        let dir = Path::new(&path);
        let name = dir.file_name().and_then(|n| n.to_str()).unwrap_or(&path);
        let available = available(dir);
        let mut items = Vec::new();
        if available {
            let mut discovered = components(dir);
            discovered[1..].sort();
            for relative in discovered {
                let folder = if relative == "." {
                    dir.to_owned()
                } else {
                    dir.join(&relative)
                };
                let component = folder.file_name().and_then(|n| n.to_str()).unwrap_or(name);
                items.push(json!({"path":relative,"name":component,"scripts":scripts(&folder).unwrap_or_default()}));
            }
        }
        repos.push(
            json!({"id":id,"name":name,"path":path,"available":available,"components":items}),
        );
    }
    Ok(Value::Array(repos))
}

pub(super) async fn manage(
    app: &tauri::AppHandle,
    root: &Path,
    project: &str,
    op: &str,
    data: &Value,
) -> Result<Value> {
    let selected = if op == "link_repository" {
        let picker = app.dialog().file().set_title("Link local repository");
        tauri::async_runtime::spawn_blocking(move || picker.blocking_pick_folder())
            .await
            .map_err(|_| "Cannot open folder picker")?
            .map(|p| p.into_path().map_err(|_| "Select a local folder"))
            .transpose()?
    } else {
        None
    };
    let mut db = links(root)?;
    if let Some(path) = selected {
        link(&mut db, project, root, &path)?;
    }
    if op == "unlink_repository" {
        unlink(&db, project, field(data, "id")?)?;
    }
    if op == "repository_config" {
        save_config(&db, project, &data["config"])?;
    }
    Ok(json!({"repos":list(&db,project)?,"config":config(&db,project)?}))
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::tempdir;
    #[test]
    fn qa_config_is_local_and_enforced() {
        let app = tempdir().unwrap();
        crate::projects::seed_test_projects(app.path());
        let mut db = links(app.path()).unwrap();
        let qa = tempdir().unwrap();
        let fe = tempdir().unwrap();
        db.execute(
            "UPDATE projects SET folder=? WHERE id='P1'",
            [qa.path().to_str().unwrap()],
        )
        .unwrap();
        link(&mut db, "P1", app.path(), fe.path()).unwrap();
        let old = config(&db, "P1").unwrap();
        assert_eq!(list(&db, "P1").unwrap().as_array().unwrap().len(), 2);
        let mut next = old.clone();
        next["mode"] = json!("qa");
        next["active"] = json!("staging");
        for bad in [
            "",
            "ftp://host",
            "https://a:b@host",
            "https://host/?key=secret",
            "https://host/#token",
            "https://host/\n",
        ] {
            next["staging"]["api"] = json!(bad);
            assert!(save_config(&db, "P1", &next).is_err());
        }
        next["staging"]["api"] = json!("https://api.example.org/v1");
        save_config(&db, "P1", &next).unwrap();
        assert_eq!(config(&db, "P2").unwrap(), old);
        assert_eq!(list(&db, "P1").unwrap().as_array().unwrap().len(), 1);
        assert_eq!(run_config(app.path(), "P1", "root", &next).unwrap(), next);
        assert!(run_config(app.path(), "P1", "linked-id", &next).is_err());
        let approved = next.clone();
        next["active"] = json!("production");
        next["production"]["base"] = json!("https://example.org");
        save_config(&db, "P1", &next).unwrap();
        assert!(run_config(app.path(), "P1", "root", &approved).is_err());
        save_config(&db, "P1", &old).unwrap();
        assert_eq!(list(&db, "P1").unwrap().as_array().unwrap().len(), 2);
    }
    #[test]
    fn links_are_local_scoped_and_revocable() {
        let app = tempdir().unwrap();
        crate::projects::seed_test_projects(app.path());
        let repo = tempdir().unwrap();
        let nested = repo.path().join("packages/api");
        fs::create_dir_all(&nested).unwrap();
        fs::write(
            nested.join("package.json"),
            r#"{"scripts":{"test":"private contents","start":"dev","test:unit":false}}"#,
        )
        .unwrap();
        let mut db = links(app.path()).unwrap();
        for _ in 0..2 {
            link(&mut db, "P1", app.path(), repo.path()).unwrap();
        }
        drop(db);
        let db = links(app.path()).unwrap();
        let repos = list(&db, "P1").unwrap();
        assert_eq!(repos.as_array().unwrap().len(), 1);
        assert_eq!(repos[0]["components"][1]["scripts"], json!(["test"]));
        assert!(!repos.to_string().contains("private contents"));
        let id = repos[0]["id"].as_str().unwrap();
        let component = repos[0]["components"][1]["path"].as_str().unwrap();
        assert_eq!(
            resolve(app.path(), "P1", id, component).unwrap(),
            nested.canonicalize().unwrap()
        );
        assert!(resolve(app.path(), "P1", id, "..").is_err());
        assert!(resolve(app.path(), "P2", id, ".").is_err());
        assert!(unlink(&db, "P2", id).is_err());
        unlink(&db, "P1", id).unwrap();
        assert!(resolve(app.path(), "P1", id, ".").is_err());
        assert!(nested.exists());
    }
    #[test]
    fn project_folder_is_an_implicit_grant() {
        let app = tempdir().unwrap();
        crate::projects::seed_test_projects(app.path());
        let folder = tempdir().unwrap();
        let path = folder.path().canonicalize().unwrap();
        let db = links(app.path()).unwrap();
        db.execute(
            "UPDATE projects SET folder=? WHERE id='P1'",
            [path.to_str().unwrap()],
        )
        .unwrap();
        fs::write(
            path.join("package.json"),
            r#"{"scripts":{"test":"example"}}"#,
        )
        .unwrap();
        let items = list(&db, "P1").unwrap();
        assert_eq!(items[0]["id"], "root");
        assert_eq!(items[0]["components"][0]["scripts"], json!(["test"]));
        assert_eq!(resolve(app.path(), "P1", "root", ".").unwrap(), path);
        assert!(unlink(&db, "P1", "root").is_err());
    }

    #[test]
    fn discovery_limits_depth_and_ignores_unsafe_paths() {
        let repo = tempdir().unwrap();
        let dir = repo.path().canonicalize().unwrap();
        for child in ["backend", "node_modules/lib", ".probem", "apps/x/y/z"] {
            let folder = dir.join(child);
            fs::create_dir_all(&folder).unwrap();
            fs::write(folder.join("Cargo.toml"), "").unwrap();
        }
        #[cfg(unix)]
        {
            let other = tempdir().unwrap();
            fs::write(
                other.path().join("package.json"),
                r#"{"scripts":{"test":"hidden"}}"#,
            )
            .unwrap();
            std::os::unix::fs::symlink(other.path(), dir.join("linked")).unwrap();
            std::os::unix::fs::symlink(other.path().join("package.json"), dir.join("package.json"))
                .unwrap();
            assert!(scripts(&dir).is_none());
        }
        assert_eq!(components(&dir), [".", "backend"]);
    }
}
