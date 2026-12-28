//! One initialized portable project per process. Tool arguments never supply paths or domain operations.
use crate::{
    domain::{field, Result},
    portable,
    workspace::{live, mcp_session_access, perform_mcp},
};
use rusqlite::{Connection, OpenFlags};
use serde_json::{json, Value};
use std::path::Path;

pub struct Workspace {
    db: Connection,
    project: String,
    writable: bool,
    ci: bool,
    token: Option<String>,
    role: String,
}

pub(super) const PLANNING: &[&str] = &[
    "resources",
    "schedule",
    "deliverables",
    "types",
    "techniques",
    "quality",
    "mitigation",
    "criteria",
];

fn storage(_: rusqlite::Error) -> String {
    "Cannot access the existing Probem workspace".into()
}

fn keys(args: &Value, allowed: &[&str]) -> Result<()> {
    if !args
        .as_object()
        .is_some_and(|args| args.keys().all(|k| allowed.contains(&k.as_str())))
    {
        return Err("Unexpected tool arguments".into());
    }
    Ok(())
}

fn select(row: &Value, fields: &[&str]) -> Value {
    let mut out = json!({});
    for key in fields {
        if let Some(v) = row
            .get(key)
            .filter(|v| v.is_string() || v.is_number() || v.is_boolean())
        {
            out[key] = v.clone();
        }
    }
    out
}

fn rows(value: &Value) -> &[Value] {
    value.as_array().map(Vec::as_slice).unwrap_or_default()
}

fn list(state: &Value, args: &Value) -> Result<Value> {
    keys(args, &["section", "offset", "limit"])?;
    let section = field(args, "section")?;
    let offset = args
        .get("offset")
        .unwrap_or(&json!(0))
        .as_u64()
        .and_then(|n| usize::try_from(n).ok())
        .ok_or("Invalid offset")?;
    let limit = args
        .get("limit")
        .unwrap_or(&json!(20))
        .as_u64()
        .filter(|n| (1..=50).contains(n))
        .ok_or("Limit must be 1–50")? as usize;
    let (values, fields): (&Value, &[&str]) = match section {
        "requirements" => (
            &state[section],
            &["id", "title", "priority", "kind", "status", "archived"],
        ),
        "cases" => (&state[section], &["id", "title", "req", "gate"]),
        "attempts" => (&state[section], &["id", "case", "source", "status", "at"]),
        "defects" => (
            &state[section],
            &["id", "case", "title", "severity", "status", "attempt"],
        ),
        "environments" => (
            &state["catalog"]["configuration"],
            &["id", "title", "status"],
        ),
        s if PLANNING.contains(&s) => (
            &state["planning"][s],
            &[
                "title", "phase", "status", "level", "decision", "start", "due", "risk", "hours",
                "capacity",
            ],
        ),
        _ => return Err("Unknown list section".into()),
    };
    let values = rows(values);
    let items: Vec<_> = values
        .iter()
        .skip(offset)
        .take(limit)
        .map(|row| select(row, fields))
        .collect();
    Ok(json!({"section":section,"offset":offset,"total":values.len(),"items":items}))
}

fn details(state: &Value, args: &Value) -> Result<Value> {
    keys(args, &["id"])?;
    let id = args["id"].as_u64().ok_or("Expected requirement ID")?;
    let req = rows(&state["requirements"])
        .iter()
        .find(|r| r["id"] == id && r["archived"] != true)
        .ok_or("Unknown requirement")?;
    let mut out = select(
        req,
        &[
            "id",
            "title",
            "description",
            "kind",
            "priority",
            "status",
            "archived",
            "acceptance",
            "module",
            "category",
            "feature",
            "source",
            "sourceType",
            "assignee",
        ],
    );
    out["tags"] = json!(rows(&req["tags"])
        .iter()
        .filter_map(Value::as_str)
        .collect::<Vec<_>>());
    out["risks"] = Value::Array(
        rows(&req["risks"])
            .iter()
            .map(|r| select(r, &["id", "title", "likelihood", "impact"]))
            .collect(),
    );
    out["criteria"] = Value::Array(
        rows(&req["criteria"])
            .iter()
            .map(|c| select(c, &["id", "format", "text", "given", "when", "then"]))
            .collect(),
    );
    out["cases"] = Value::Array(
        rows(&state["cases"])
            .iter()
            .filter(|c| c["req"] == id)
            .map(|c| {
                let mut item = select(c, &["id", "title", "expected", "gate"]);
                let key = c["id"].to_string();
                if let Some(record) = rows(&state["catalog"]["caseDetails"])
                    .iter()
                    .find(|row| row["id"] == key)
                {
                    item["steps"] = json!(record["notes"].as_str().unwrap_or_default());
                    item["preconditions"] = json!(record["value"].as_str().unwrap_or_default());
                }
                item
            })
            .collect(),
    );
    Ok(out)
}

fn summary(state: &Value) -> Value {
    let mut out = select(state, &["revision", "approved", "ready", "decision"]);
    out["signed"] = json!(state["signoff"].as_str().is_some_and(|v| !v.is_empty()));
    out["metrics"] = select(
        &state["metrics"],
        &[
            "mapped",
            "total",
            "planned",
            "conclusive",
            "passes",
            "retries",
        ],
    );
    for key in ["requirements", "cases", "attempts", "defects"] {
        out[key] = json!(rows(&state[key]).len());
    }
    out
}

impl Workspace {
    #[cfg(test)]
    fn open(folder: &Path, writable: bool) -> Result<Self> {
        let mut db = Connection::open_with_flags(
            folder.join(".probem/workspace.sqlite"),
            OpenFlags::SQLITE_OPEN_READ_WRITE,
        )
        .map_err(storage)?;
        crate::accounts::attach(&db, folder)?;
        let grant = crate::workspace::mcp_grant(
            &mut db,
            "P1",
            "",
            "mcp_issue",
            &json!({"write":writable}),
        )?;
        Self::connect(folder, folder, writable, grant["token"].as_str().map(str::to_owned))
    }
    pub fn connect(root: &Path, folder: &Path, writable: bool, token: Option<String>) -> Result<Self> {
        Self::connect_scoped(root, folder, writable, token, false)
    }
    pub(super) fn connect_ci(root: &Path, folder: &Path, token: String) -> Result<Self> {
        Self::connect_scoped(root, folder, true, Some(format!("ci:{token}")), true)
    }
    fn connect_scoped(root: &Path, folder: &Path, writable: bool, token: Option<String>, ci: bool) -> Result<Self> {
        let dir = folder
            .canonicalize()
            .map_err(|_| "Select an existing project folder")?
            .join(".probem");
        let project = portable::portable_id(&dir)?;
        if !portable::database(&dir)? {
            return Err("Open this project in Probem first".into());
        }
        let flags = if writable {
            OpenFlags::SQLITE_OPEN_READ_WRITE
        } else {
            OpenFlags::SQLITE_OPEN_READ_ONLY
        };
        let db = Connection::open_with_flags(
            dir.join("workspace.sqlite"),
            flags | OpenFlags::SQLITE_OPEN_NOFOLLOW,
        )
        .map_err(storage)?;
        crate::accounts::attach(&db, root)?;
        db.execute_batch("PRAGMA trusted_schema=OFF;")
            .map_err(storage)?;
        let role = if ci {
            crate::workspace::ci_access(&db, token.as_deref().ok_or("Missing import token")?)?
        } else {
            mcp_session_access(&db, token.as_deref(), writable)?
        };
        let mut workspace = Self {
            role,
            token,
            db,
            project,
            writable,
            ci,
        };
        workspace.snapshot()?;
        Ok(workspace)
    }

    fn snapshot(&mut self) -> Result<Value> {
        let dir = crate::workspace::data_dir(&self.db)?;
        if portable::portable_id(dir)? != self.project || !portable::database(dir)? {
            return Err("Project changed. Reconnect.".into());
        }
        let tx = self.db.transaction().map_err(storage)?;
        let current = if self.ci {
            crate::workspace::ci_access(&tx, self.token.as_deref().ok_or("Missing import token")?)?
        } else {
            mcp_session_access(&tx, self.token.as_deref(), self.writable)?
        };
        if self.ci && current != self.role {
            return Err("Access changed. Reconnect.".into());
        }
        self.role = current;
        live(&tx)
    }

    pub(super) fn available(&self) -> Result<Vec<Value>> {
        let role = mcp_session_access(&self.db, self.token.as_deref(), self.writable)?;
        Ok(super::tools::list(&role, self.writable))
    }

    pub(super) fn import_report(&mut self, format: &str, receipt: &str, build: &str, raw: &str) -> Result<Value> {
        let state = self.snapshot()?;
        let token = self.token.as_deref().ok_or("Missing CI grant")?;
        crate::workspace::import_ci(&mut self.db, &self.project,
            &json!({"format":format,"receipt":receipt,"reportBuild":build,"raw":raw,
                "version":state["version"],"retainReport":true}), token)
    }

    pub fn call(&mut self, tool: &str, args: &Value) -> Result<Value> {
        let state = self.snapshot()?;
        if !super::tools::list(&self.role, self.writable)
            .iter()
            .any(|t| t["name"] == tool)
        {
            return Err("Tool unavailable for this MCP session".into());
        }
        let version = state["version"].as_u64().unwrap_or(0);
        let mut result = match tool {
            "probem_overview" | "probem_closure" => {
                keys(args, &[])?;
                let mut out = summary(&state);
                if tool == "probem_closure" {
                    let count = |key: &str| state["metrics"][key].as_u64().unwrap_or(0);
                    out["unmappedRequirements"] =
                        json!(count("total").saturating_sub(count("mapped")));
                    out["inconclusiveCases"] =
                        json!(count("planned").saturating_sub(count("conclusive")));
                    out["failedCases"] = json!(count("conclusive").saturating_sub(count("passes")));
                    out["openDefects"] = json!(rows(&state["defects"])
                        .iter()
                        .filter(|d| d["status"] != "closed")
                        .count());
                }
                out
            }
            "probem_get_schema" => {
                keys(args, &["section"])?;
                super::discovery::describe(args, &self.role, self.writable)?
            }
            "probem_list" => list(&state, args)?,
            "probem_requirement_details" => details(&state, args)?,
            _ => {
                if !self.writable {
                    return Err("Read-only MCP session".into());
                }
                if args["version"].as_u64() != Some(version) {
                    return Err("Supply the current workspace version from probem_overview".into());
                }
                let (op, mut data) = match tool {
                    "probem_transition_defect" => {
                        keys(args, &["id", "version"])?;
                        if args["id"].as_u64().unwrap_or(0) == 0 {
                            return Err("Expected defect ID".into());
                        }
                        ("transition", args.clone())
                    }
                    "probem_add_requirement" | "probem_update_requirement" => {
                        let mut allowed = vec![
                            "version",
                            "title",
                            "description",
                            "priority",
                            "kind",
                            "module",
                            "category",
                            "feature",
                            "source",
                            "sourceType",
                            "assignee",
                            "tags",
                        ];
                        if tool == "probem_update_requirement" {
                            allowed.push("id");
                            if args["id"].as_u64().unwrap_or(0) == 0
                                || args.as_object().is_none_or(|a| a.len() < 3)
                            {
                                return Err("Supply a requirement ID and at least one field".into());
                            }
                        }
                        keys(args, &allowed)?;
                        ("requirement", args.clone())
                    }
                    "probem_add_acceptance_criterion" => {
                        keys(args, &["version", "id", "text"])?;
                        let id = args["id"].as_u64().ok_or("Expected requirement ID")?;
                        let req = rows(&state["requirements"])
                            .iter()
                            .find(|r| r["id"] == id && r["archived"] != true)
                            .ok_or("Unknown requirement")?;
                        let mut criteria = rows(&req["criteria"]).to_vec();
                        let next = criteria
                            .iter()
                            .filter_map(|item| item["id"].as_u64())
                            .max()
                            .unwrap_or(0)
                            .checked_add(1)
                            .ok_or("Criterion ID limit reached")?;
                        criteria.push(json!({"id":next,"format":"Text","text":field(args,"text")?,"given":"","when":"","then":""}));
                        ("requirement", json!({"id":id,"criteria":criteria}))
                    }
                    "probem_add_case" => {
                        keys(
                            args,
                            &[
                                "version",
                                "req",
                                "key",
                                "title",
                                "expected",
                                "gate",
                                "steps",
                                "preconditions",
                            ],
                        )?;
                        let mut item = args.clone();
                        if args.get("steps").is_some() {
                            if args.get("preconditions").is_none() {
                                item["preconditions"] = json!("");
                            }
                        } else if args.get("preconditions").is_some() {
                            return Err("Preconditions require steps".into());
                        }
                        ("case", item)
                    }
                    "probem_record_manual" => {
                        keys(args, &["version", "case", "status", "evidence"])?;
                        ("manual", args.clone())
                    }
                    "probem_add_planning" => {
                        keys(args, &["version", "section", "row"])?;
                        let section = field(args, "section")?;
                        if !PLANNING.contains(&section) {
                            return Err("Invalid planning section".into());
                        }
                        let mut items = rows(&state["planning"][section]).to_vec();
                        items.push(args["row"].clone());
                        ("planning", json!({"section":section,"rows":items}))
                    }
                    "probem_add_environment" => {
                        keys(args, &["version", "title", "notes", "owner", "status"])?;
                        if args.get("status").is_some() {
                            field(args, "status")?;
                        }
                        if args.get("owner").is_some_and(|value| !value.is_string()) {
                            return Err("Expected owner text".into());
                        }
                        let mut items = rows(&state["catalog"]["configuration"]).to_vec();
                        let mut item = select(args, &["title", "owner", "notes", "status"]);
                        item["id"] = json!(uuid::Uuid::new_v4().to_string());
                        items.push(item);
                        ("catalog", json!({"section":"configuration","rows":items}))
                    }
                    _ => return Err("Unknown tool".into()),
                };
                // The domain represents a never-written workspace with no version key.
                data["version"] = state["version"].clone();
                return perform_mcp(
                    &mut self.db,
                    &self.project,
                    op,
                    &data,
                    self.token.as_deref(),
                );
            }
        };
        result["role"] = json!(self.role);
        result["version"] = json!(version);
        Ok(result)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn project() -> tempfile::TempDir {
        let folder = tempfile::tempdir().unwrap();
        let app = tempfile::tempdir().unwrap();
        crate::projects::seed_test_projects(app.path());
        drop(crate::workspace::open(app.path(), "P1").unwrap());
        crate::portable::prepare(folder.path(), &app.path().join("P1"), "P1").unwrap();
        folder
    }

    #[test]
    fn personal_access_is_scoped_and_revocable() {
        let dir = project();
        assert!(Workspace::connect(dir.path(), dir.path(), false, None).is_err());
        let mut reader = Workspace::open(dir.path(), false).unwrap();
        assert!(Workspace::connect(dir.path(), dir.path(), true, reader.token.clone()).is_err());
        let copy = project();
        let mut db = Connection::open(dir.path().join(".probem/workspace.sqlite")).unwrap();
        crate::accounts::attach(&db, dir.path()).unwrap();
        db.execute(
            "VACUUM INTO ?",
            [copy.path().join("clone.sqlite").to_str().unwrap()],
        )
        .unwrap();
        let clone = Connection::open(copy.path().join("clone.sqlite")).unwrap();
        assert!(crate::workspace::mcp_access(&clone, reader.token.as_deref(), false).is_err());
        assert!(reader.call("probem_overview", &json!({})).is_ok());
        let mut writer = Workspace::open(dir.path(), true).unwrap();
        assert!(reader.call("probem_overview", &json!({})).is_err());
        crate::workspace::mcp_grant(&mut db, "P1", "", "mcp_revoke", &json!({})).unwrap();
        assert!(writer.call("probem_overview", &json!({})).is_err());
    }

    #[test]
    fn open_requires_initialized_personal_storage() {
        let empty = tempfile::tempdir().unwrap();
        assert!(Workspace::open(empty.path(), true).is_err());
        assert!(!empty.path().join(".probem").exists());
        let dir = project();
        let mut client = Workspace::open(dir.path(), false).unwrap();
        assert!(client.db.is_readonly(rusqlite::MAIN_DB).unwrap());
        assert!(client
            .call(
                "probem_add_requirement",
                &json!({"version":0,"title":"Hidden"})
            )
            .is_err());
        let admin = Connection::open(dir.path().join(".probem/workspace.sqlite")).unwrap();
        admin
            .execute("INSERT INTO users VALUES ('lead','fixture')", [])
            .unwrap();
        assert!(client.call("probem_overview", &json!({})).is_err());
        assert!(Workspace::open(dir.path(), true).is_err());
    }

    #[test]
    fn writes_require_current_version_and_only_append() {
        let dir = project();
        let mut client = Workspace::open(dir.path(), true).unwrap();
        let mut data = json!({"title":"Order","description":"Checkout"});
        assert!(client.call("probem_add_requirement", &data).is_err());
        data["version"] = json!(0);
        let created = client.call("probem_add_requirement", &data).unwrap();
        assert!(client.call("probem_add_requirement", &data).is_err());
        data["version"] = created["version"].clone();
        data["id"] = json!(1);
        assert!(client.call("probem_add_requirement", &data).is_err());
        assert!(client
            .call("approve", &json!({"version":created["version"]}))
            .is_err());
        let mut version = created["version"].clone();
        for text in ["First", "Second"] {
            let added = client
                .call(
                    "probem_add_acceptance_criterion",
                    &json!({"version":version,"id":1,"text":text}),
                )
                .unwrap();
            version = added["version"].clone();
        }
        let details = client
            .call("probem_requirement_details", &json!({"id":1}))
            .unwrap();
        assert_eq!(details["criteria"][0]["text"], "First");
        assert_eq!(details["criteria"][1]["text"], "Second");
        assert!(details.get("attachments").is_none());
        assert!(client
            .call("probem_list", &json!({"section":"variables"}))
            .is_err());
        let req = client
            .call("probem_list", &json!({"section":"requirements"}))
            .unwrap();
        assert_eq!(req["total"], 1);
        assert!(req["items"][0].get("description").is_none());
    }

    #[test]
    fn append_actions_preserve_readiness_and_metadata_boundaries() {
        let folder = project();
        let mut client = Workspace::open(folder.path(), true).unwrap();
        let mut version = json!(0);
        for (tool, mut args) in [
            ("probem_add_requirement", json!({"title":"Invoice"})),
            (
                "probem_add_case",
                json!({"title":"Submit","req":1,"expected":"Saved","gate":"optional","key":"submit","steps":"Press submit"}),
            ),
            (
                "probem_add_planning",
                json!({"section":"resources","row":{"title":"Smoke","hours":"1","owner":"A"}}),
            ),
            (
                "probem_add_environment",
                json!({"title":"QA","notes":"hidden details"}),
            ),
        ] {
            args["version"] = version;
            version = client.call(tool, &args).unwrap()["version"].clone();
        }
        let req = client
            .call("probem_requirement_details", &json!({"id":1}))
            .unwrap();
        assert_eq!(req["cases"][0]["steps"], "Press submit");
        assert_eq!(req["cases"][0]["preconditions"], "");
        assert!(client.call("probem_add_case",&json!({"version":version,"req":1,"key":"second","title":"Try","expected":"Saved","gate":"optional","preconditions":"Login"})).is_err());
        let env = client
            .call("probem_list", &json!({"section":"environments"}))
            .unwrap();
        assert_eq!(env["items"][0]["title"], "QA");
        assert!(!env.to_string().contains("hidden details"));
        assert!(client.call("probem_record_manual",&json!({"version":version,"case":1,"status":"pass","evidence":"Reported observation"})).is_err());
        assert_eq!(
            client.call("probem_closure", &json!({})).unwrap()["attempts"],
            0
        );
        crate::workspace::perform(
            &mut client.db,
            folder.path(),
            &client.project,
            "personal",
            "ready",
            &json!({"version":version,"build":true,"access":true,"data":true,"target":true,"plugins":true}),
        )
        .unwrap();
        let overview = client.call("probem_overview", &json!({})).unwrap();
        client
            .call(
                "probem_record_manual",
                &json!({"version":overview["version"],"case":1,"status":"pass","evidence":"Reported observation"}),
            )
            .unwrap();
        assert_eq!(
            client.call("probem_closure", &json!({})).unwrap()["attempts"],
            1
        );
    }

    #[test]
    fn schema_is_read_only_and_rejected_values_do_not_advance_version() {
        let folder = project();
        let mut reader = Workspace::open(folder.path(), false).unwrap();
        let all = reader.call("probem_get_schema", &json!({})).unwrap();
        assert_eq!(all["writable"], false);
        assert_eq!(all["version"], 0);
        for name in PLANNING {
            assert!(all["sections"][name]["fields"].is_array());
        }
        assert!(reader
            .call("probem_get_schema", &json!({"section":"invalid"}))
            .is_err());
        let mut writer = Workspace::open(folder.path(), true).unwrap();
        let one = writer
            .call("probem_get_schema", &json!({"section":"techniques"}))
            .unwrap();
        assert_eq!(one["sections"].as_object().unwrap().len(), 1);
        let mut args = json!({"version":0,"section":"techniques","row":{"title":"invalid","basis":"R1","notes":"Apply","coverage":"All"}});
        assert!(writer.call("probem_add_planning", &args).is_err());
        assert!(writer
            .call(
                "probem_add_environment",
                &json!({"version":0,"title":"QA","notes":"Setup","status":"invalid"})
            )
            .is_err());
        args["row"]["title"] = one["sections"]["techniques"]["fields"][0]["options"][0].clone();
        let saved = writer.call("probem_add_planning", &args).unwrap();
        assert!(saved["version"].as_u64().unwrap() > 0);
        assert_eq!(
            writer.call("probem_overview", &json!({})).unwrap()["version"],
            saved["version"]
        );
    }

    #[test]
    fn requirement_patch_preserves_fields_and_requires_an_existing_id() {
        let folder = project();
        let mut client = Workspace::open(folder.path(), true).unwrap();
        let created = client
            .call(
                "probem_add_requirement",
                &json!({"version":0,"title":"Login","module":"Auth"}),
            )
            .unwrap();
        for id in [json!(null), json!(0), json!(2)] {
            assert!(client
                .call(
                    "probem_update_requirement",
                    &json!({"version":created["version"],"id":id,"feature":"OTP"})
                )
                .is_err());
        }
        assert!(client
            .call(
                "probem_update_requirement",
                &json!({"version":created["version"],"id":1,"tags":["QA","qa"]})
            )
            .is_err());
        let patch = json!({"version":created["version"],"id":1,"feature":"OTP","tags":["QA"]});
        let updated = client.call("probem_update_requirement", &patch).unwrap();
        assert!(client.call("probem_update_requirement", &patch).is_err());
        let req = client
            .call("probem_requirement_details", &json!({"id":1}))
            .unwrap();
        assert_eq!(req["module"], "Auth");
        assert_eq!(req["feature"], "OTP");
        assert_eq!(req["tags"], json!(["QA"]));
        assert_eq!(req["version"], updated["version"]);
    }

    #[test]
    fn open_connection_tracks_role_without_changing_write_ceiling() {
        use crate::workspace::{login, mcp_grant, switch_role};
        let folder = project();
        let root = folder.path();
        let mut db = Connection::open(root.join(".probem/workspace.sqlite")).unwrap();
        crate::accounts::attach(&db, root).unwrap();
        crate::accounts::enroll_owner(&mut db, "local-owner", "test-password").unwrap();
        let login = login(&mut db, "P1",
            &json!({"username":"local-owner","password":"test-password"}), false).unwrap();
        let session = login["token"].as_str().unwrap();
        let grant = mcp_grant(&mut db, "P1", session, "mcp_issue", &json!({"write":true})).unwrap();
        let key = grant["token"].as_str().unwrap();
        let mut writer = Workspace::connect(root, root, true, Some(key.into())).unwrap();
        let reader = Workspace::connect(root, root, false, Some(key.into())).unwrap();
        assert_eq!(writer.available().unwrap(), super::super::tools::list("lead", true));
        for role in ["viewer", "pm", "developer", "tester", "owner"] {
            switch_role(&db, "P1", session, &json!({"role":role})).unwrap();
            assert_eq!(writer.available().unwrap(), super::super::tools::list(role, true));
            assert_eq!(reader.available().unwrap(), super::super::tools::list(role, false));
            let schema = writer.call("probem_get_schema", &json!({})).unwrap();
            assert_eq!(schema["role"], role);
            if matches!(role, "viewer" | "pm") {
                assert_eq!(schema["writable"], false);
                assert!(writer.call("probem_add_requirement",
                    &json!({"version":0,"title":"Denied"})).is_err());
                assert_eq!(writer.call("probem_overview", &json!({})).unwrap()["version"], 0);
            }
        }
        writer.call("probem_add_requirement", &json!({"version":0,"title":"Allowed"})).unwrap();
    }

    #[test]
    fn http_token_tracks_host_role_for_lists_and_direct_calls() {
        use crate::workspace::host::dispatch;
        let folder = project();
        let root = folder.path();
        let mut db = Connection::open(root.join(".probem/workspace.sqlite")).unwrap();
        crate::accounts::attach(&db, root).unwrap();
        crate::accounts::enroll_owner(&mut db, "host-owner", "test-password").unwrap();
        let credentials = json!({"username":"host-owner","password":"test-password"});
        let login = dispatch(root, root, "login", "", &credentials).unwrap();
        let session = login["token"].as_str().unwrap();
        let grant = dispatch(root, root, "mcp_issue", session, &json!({"write":true})).unwrap();
        let key = grant["token"].as_str().unwrap();
        let request = |method, params: Value| super::super::http_reply(root, root, key,
            json!({"jsonrpc":"2.0","id":1,"method":method,"params":params})).unwrap().unwrap();
        for role in ["viewer", "pm", "owner"] {
            dispatch(root, root, "switch_role", session, &json!({"role":role})).unwrap();
            let tools = request("tools/list", json!({}));
            assert_eq!(tools["result"]["tools"], json!(super::super::tools::list(role, true)));
            let read = request("tools/call", json!({"name":"probem_overview"}));
            assert_eq!(read["result"]["isError"], false);
            let write = request("tools/call", json!({"name":"probem_add_requirement",
                "arguments":{"version":0,"title":"Host requirement"}}));
            assert_eq!(write["result"]["isError"], role != "owner");
        }
    }

    #[test]
    fn lead_combines_tester_and_developer_tools_while_developer_only_advances_defects() {
        use crate::workspace::{accounts, login, mcp_grant, perform};
        let folder = project();
        let mut db = Connection::open(folder.path().join(".probem/workspace.sqlite")).unwrap();
        crate::accounts::attach(&db, folder.path()).unwrap();
        let setup = json!({"role":"lead","lead":"unique-lead-pass","password":"testing-pass"});
        let lead = login(&mut db, "P1", &setup, true).unwrap();
        let grant = mcp_grant(
            &mut db,
            "P1",
            lead["token"].as_str().unwrap(),
            "mcp_issue",
            &json!({"write":true}),
        )
        .unwrap();
        let mut lead = Workspace::connect(
            folder.path(),
            folder.path(),
            true,
            Some(grant["token"].as_str().unwrap().into()),
        )
        .unwrap();
        let schema = lead.call("probem_get_schema", &json!({})).unwrap();
        for role in ["tester", "developer"] {
            for tool in super::super::tools::list(role, true) {
                if tool["annotations"]["readOnlyHint"] == false {
                    assert_eq!(
                        schema["inputs"][tool["name"].as_str().unwrap()],
                        tool["inputSchema"]
                    );
                }
            }
        }
        let dev = json!({"username":"fixer","password":"fixture-dev-pass","role":"developer"});
        accounts(&mut db, "lead", "add_account", &dev).unwrap();
        let session = login(&mut db, "P1", &dev, false).unwrap();
        let token = session["token"].as_str().unwrap();
        let grant = mcp_grant(&mut db, "P1", token, "mcp_issue", &json!({"write":true})).unwrap();
        let mut mcp = Workspace::connect(
            folder.path(),
            folder.path(),
            true,
            Some(grant["token"].as_str().unwrap().into()),
        )
        .unwrap();
        let schema = mcp.call("probem_get_schema", &json!({})).unwrap();
        assert_eq!(schema["role"], "developer");
        assert_eq!(schema["inputs"].as_object().unwrap().len(), 1);
        assert_eq!(
            schema["sections"]["defects"]["writeTools"],
            json!(["probem_transition_defect"])
        );
        assert!(mcp
            .call(
                "probem_add_requirement",
                &json!({"version":0,"title":"Denied"})
            )
            .is_err());
        let mut plan = json!({"plan":"Smoke","build":"42","quality":{}});
        for q in crate::domain::QUALITY {
            plan["quality"][q] = json!("");
        }
        for (role, op, mut data) in [
            ("tester", "plan", plan),
            ("tester", "requirement", json!({"title":"Checkout"})),
            (
                "tester",
                "case",
                json!({"req":1,"title":"Login","expected":"OK","gate":"mandatory","key":"login"}),
            ),
            ("lead", "approve", json!({})),
            (
                "lead",
                "ready",
                json!({"build":true,"access":true,"data":true,"target":true,"plugins":true}),
            ),
            (
                "tester",
                "manual",
                json!({"case":1,"status":"fail","evidence":"500"}),
            ),
            ("tester", "defect", json!({"attempt":1,"title":"Error"})),
        ] {
            data["version"] = live(&db).unwrap()["version"].clone();
            perform(&mut db, folder.path(), "P1", role, op, &data).unwrap();
        }
        for next in ["triaged", "fixing", "ready-for-retest"] {
            let version = mcp.call("probem_overview", &json!({})).unwrap()["version"].clone();
            let data = json!({"version":version,"id":1});
            let caller = if next == "fixing" {
                &mut lead
            } else {
                &mut mcp
            };
            caller.call("probem_transition_defect", &data).unwrap();
            assert!(mcp.call("probem_transition_defect", &data).is_err());
            assert_eq!(live(&db).unwrap()["defects"][0]["status"], next);
        }
        let version = live(&db).unwrap()["version"].clone();
        assert!(mcp
            .call(
                "probem_transition_defect",
                &json!({"id":1,"version":version})
            )
            .is_err());
        assert!(mcp
            .call(
                "probem_record_manual",
                &json!({"version":version,"case":1,"status":"pass","evidence":"test"})
            )
            .is_err());
        assert_eq!(live(&db).unwrap()["version"], version);
        lead.call(
            "probem_record_manual",
            &json!({"version":version,"case":1,"status":"pass","evidence":"Retest passed"}),
        )
        .unwrap();
        assert_eq!(live(&db).unwrap()["defects"][0]["status"], "closed");
        mcp_grant(&mut db, "P1", token, "mcp_revoke", &json!({})).unwrap();
        assert!(mcp.call("probem_overview", &json!({})).is_err());
    }
}
