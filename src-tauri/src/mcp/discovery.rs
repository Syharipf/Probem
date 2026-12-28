use crate::domain::{catalog, planning, Result};
use serde_json::{json, Value};

pub(super) fn sections() -> Vec<&'static str> {
    planning::schema()
        .as_object()
        .unwrap()
        .keys()
        .map(String::as_str)
        .chain(
            catalog::schemas()
                .as_object()
                .unwrap()
                .values()
                .map(|s| s["section"].as_str().unwrap()),
        )
        .chain(["requirements", "cases", "attempts", "defects"])
        .collect()
}

pub(super) fn describe(args: &Value, role: &str, writable: bool) -> Result<Value> {
    let names = sections();
    let selected = match args.get("section") {
        None => names,
        Some(s) => vec![s
            .as_str()
            .filter(|name| names.contains(name))
            .ok_or("Unknown schema section")?],
    };
    let mut inputs = json!({});
    for tool in super::tools::list(role, true) {
        if tool["annotations"]["readOnlyHint"] == false {
            inputs[tool["name"].as_str().unwrap()] = tool["inputSchema"].clone();
        }
    }
    let mut out = json!({"writable":writable && inputs != json!({}),"sections":{}});
    for name in selected {
        let mut item = if let Some(plan) = planning::schema().get(name) {
            let mut item = plan.clone();
            item["maxRows"] = json!(200);
            for f in item["fields"].as_array_mut().unwrap() {
                f["type"] = json!("string");
                f["required"] = json!(f["optional"] != true);
                if f.get("maxBytes").is_none() {
                    f["maxBytes"] = json!(4096);
                }
                match f["kind"].as_str() {
                    Some("hours") => f["constraint"] = json!("Decimal string, 0 < hours <= 100000"),
                    Some("date") => f["constraint"] = json!("YYYY-MM-DD, start <= due"),
                    _ => {}
                }
                if f["key"] == "risk" {
                    f["relation"] =
                        json!("Active requirement ID:risk ID from probem_requirement_details");
                }
            }
            if name == "quality" {
                item["unique"] = json!(["title"]);
            }
            item
        } else if let Some(page) = catalog::schemas()
            .as_object()
            .unwrap()
            .values()
            .find(|p| p["section"] == name)
        {
            let mut item = page.clone();
            let mut required = vec!["title", "notes"];
            if matches!(name, "variables" | "endpoints") {
                required.push("value");
            }
            if name == "suites" {
                required.push("cases");
            }
            item["required"] = json!(required);
            item["maxRows"] = json!(200);
            item["fieldType"] = json!("string");
            item["maxBytesPerField"] = json!(4096);
            if page["environment"] == true {
                item["relations"]["environment"] = json!("configuration.id");
            }
            if page["cases"] == true {
                item["relations"]["cases"] = json!("Unique comma-separated cases.id");
            }
            if name == "scenarios" {
                item["relations"]["req"] = json!("Active requirements.id");
            }
            if name == "caseDetails" {
                item["relations"]["id"] = json!("cases.id");
            }
            item
        } else {
            json!({})
        };
        let tools: &[&str] = match name {
            "requirements" => &[
                "probem_add_requirement",
                "probem_update_requirement",
                "probem_add_acceptance_criterion",
            ],
            "cases" => {
                item["relations"]["req"] = json!("Active requirements.id");
                item["requires"] = json!({"preconditions":"steps"});
                &["probem_add_case"]
            }
            "defects" => {
                item["relations"]["case"] = json!("cases.id");
                &["probem_transition_defect"]
            }
            "attempts" => {
                item["relations"]["case"] = json!("cases.id");
                &["probem_record_manual"]
            }
            "configuration" => &["probem_add_environment"],
            _ if planning::schema().get(name).is_some() => &["probem_add_planning"],
            _ => &[],
        };
        let tools: Vec<&str> = tools
            .iter()
            .copied()
            .filter(|name| inputs.get(*name).is_some())
            .collect();
        item["writeTools"] = json!(tools);
        for tool in tools {
            out["inputs"][tool] = inputs[tool].clone();
        }
        out["sections"][name] = item;
    }
    Ok(out)
}
