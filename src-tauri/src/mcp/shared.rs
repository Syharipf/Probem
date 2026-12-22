//! A cloud grant cannot be used to access a local project or an arbitrary URL.
use super::{serve, tools::schema, Session};
use crate::{cloud, domain::Result};
use serde_json::{json, Value};
use std::io;

fn available(write: bool) -> Vec<Value> {
    let mut tools = vec![
        schema(
            "probem_overview",
            "Read the shared project name, role and current version.",
            json!({}),
            &[],
        ),
        schema(
            "probem_get_schema",
            "Read the available shared project tool schemas.",
            json!({}),
            &[],
        ),
        schema(
            "probem_report",
            "Read one published STLC report by zero-based stage index, from 0 to 5.",
            json!({"index":{"type":"integer","minimum":0,"maximum":5}}),
            &["index"],
        ),
        schema(
            "probem_list_defects",
            "Read current shared defects and their live workflow status.",
            json!({}),
            &[],
        ),
    ];
    if write {
        tools.push(schema("probem_transition_defect","Advance a shared defect one step through ready for retest. Use the latest version. Cannot close or retest.",json!({"id":{"type":"string","pattern":"^DEF-[0-9]{3,16}$"},"version":{"type":"integer","minimum":1}}),&["id","version"]));
    }
    for tool in &mut tools {
        tool["annotations"]["openWorldHint"] = json!(true);
    }
    tools
}

fn validate(name: &str, args: &Value, write: bool) -> Result<()> {
    let fields = args.as_object().ok_or("Expected an object")?;
    let valid = match name {
        "probem_overview" | "probem_get_schema" | "probem_list_defects" => fields.is_empty(),
        "probem_report" => fields.len() == 1 && args["index"].as_u64().is_some_and(|n| n < 6),
        "probem_transition_defect" => {
            write
                && fields.len() == 2
                && args["version"]
                    .as_u64()
                    .is_some_and(|v| v > 0 && v <= i32::MAX as u64)
                && args["id"]
                    .as_str()
                    .and_then(|id| id.strip_prefix("DEF-"))
                    .is_some_and(|n| {
                        (3..=16).contains(&n.len()) && n.bytes().all(|b| b.is_ascii_digit())
                    })
        }
        _ => false,
    };
    if valid {
        Ok(())
    } else {
        Err("Invalid arguments or unavailable cloud tool.".into())
    }
}

pub(super) fn run(id: uuid::Uuid, token: String, write: bool) -> Result<()> {
    let (origin, key) = cloud::config()?;
    let client = cloud::client()?;
    let call = |tool: &str, args: &Value| -> Result<Value> {
        tauri::async_runtime::block_on(async {
            let response = client
                .post(format!("{origin}/rest/v1/rpc/probem_cloud_mcp"))
                .header("apikey", key)
                .json(&json!({"p_id":id.to_string(),"p_token":token,"p_tool":tool,"p_args":args}))
                .send()
                .await
                .map_err(|_| "Cannot connect to the configured Supabase project.")?;
            let ok = response.status().is_success();
            let body: Value = response
                .json()
                .await
                .map_err(|_| "Unexpected cloud response.")?;
            if !ok {
                return Err(match body["message"].as_str() {
                    Some("Project changed. Refresh and review the new version.") => {
                        "Refresh the project version before writing."
                    }
                    Some("Transition denied or retest evidence required") => {
                        "This defect requires a tester or is already closed."
                    }
                    _ => "Cloud access denied. Check the project, migration and token.",
                }
                .into());
            }
            Ok(body)
        })
    };
    let info = call("probem_overview", &json!({}))?;
    if write && info["writable"] != true {
        return Err("A write-enabled cloud token is required.".into());
    }
    let tools = available(write);
    let mut session = Session::default();
    serve(io::stdin().lock(), io::stdout().lock(), |request| {
        session.reply(request, &tools, |name, args| {
            validate(name, args, write)?;
            if name == "probem_get_schema" {
                let mut result = call("probem_overview", &json!({}))?;
                result["tools"] = json!(tools);
                result["writable"] = json!(write);
                Ok(result)
            } else {
                let mut result = call(name, args)?;
                if name == "probem_overview" {
                    result["writable"] = json!(write);
                }
                Ok(result)
            }
        })
    })
    .map_err(|e| e.to_string())
}

#[test]
fn shared_tools_are_strictly_scoped() {
    let args = json!({"id":"DEF-004","version":2});
    assert!(validate("probem_transition_defect", &args, true).is_ok());
    assert!(validate("probem_transition_defect", &args, false).is_err());
    assert!(validate("probem_report", &json!({"index":6}), true).is_err());
    assert!(validate("probem_overview", &json!({"project":"other"}), true).is_err());
    assert!(validate("probem_record_manual", &json!({}), true).is_err());
    assert!(available(false)
        .iter()
        .all(|tool| tool["annotations"]["readOnlyHint"] == true));
}
