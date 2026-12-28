use super::{field, now, Result, State, V};
use chrono::{DateTime, Duration, Utc};
use serde_json::json;

pub(super) const SECTIONS: [&str; 6] = [
    "configuration",
    "variables",
    "endpoints",
    "dependencies",
    "devices",
    "tools",
];
const HISTORY_LIMIT: usize = 200;

pub(super) fn valid_build_identifier(value: &str) -> bool {
    !value.is_empty()
        && value.len() <= 64
        && value.bytes().any(|b| b.is_ascii_digit())
        && value
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_' | b'.' | b'+'))
}

impl State {
    pub(super) fn note_readiness(&mut self, action: &str, reason: &str, actor: &str) {
        self.readiness_history.push(json!({
            "action": action, "at": now(), "reason": reason, "actor": actor,
            "build": self.build, "revision": self.revision,
        }));
        if self.readiness_history.len() > HISTORY_LIMIT {
            self.readiness_history.remove(0);
        }
    }

    pub(super) fn environment_changed(&mut self, section: &str) {
        let reason = format!("Environment configuration changed ({section})");
        if self.ready || self.readiness_override.is_some() {
            self.note_readiness("Invalidated", &reason, "System");
        }
        self.ready = false;
        self.invalidated = Some(reason);
        self.readiness_override = None;
        for check in &mut self.environment_checks {
            check["stale"] = json!(true);
        }
    }

    pub(super) fn override_readiness(&mut self, data: &V) -> Result<()> {
        if !self.personal && !self.approved {
            return Err("Approve the team baseline before granting a readiness exception.".into());
        }
        if self.ready {
            return Err("This revision is already ready.".into());
        }
        let reason = field(data, "reason")?;
        let actor =
            data["actor"]
                .as_str()
                .unwrap_or(if self.personal { "Personal" } else { "QA Lead" });
        let now = Utc::now();
        let expires = DateTime::parse_from_rfc3339(field(data, "expires")?)
            .map_err(|_| "Choose a valid exception expiry.")?
            .with_timezone(&Utc);
        if expires <= now || expires > now + Duration::hours(24) {
            return Err("Readiness exceptions must expire within the next 24 hours.".into());
        }
        self.readiness_override = Some(json!({
            "reason":reason, "actor":actor, "at":now.to_rfc3339(), "expires":expires.to_rfc3339(),
            "build":self.build, "revision":self.revision,
        }));
        self.note_readiness("Exception granted", reason, actor);
        Ok(())
    }

    pub(super) fn readiness_override_active(&self) -> bool {
        self.readiness_override.as_ref().is_some_and(|entry| {
            entry["build"] == self.build
                && entry["revision"] == self.revision
                && entry["expires"]
                    .as_str()
                    .and_then(|date| DateTime::parse_from_rfc3339(date).ok())
                    .is_some_and(|date| date.with_timezone(&Utc) > Utc::now())
        })
    }

    pub(super) fn environment_event(&mut self, data: &V) -> Result<()> {
        let id = field(data, "id")?;
        let kind = match field(data, "kind")? {
            kind @ ("endpoint" | "version") => kind,
            _ => return Err("Unknown environment check.".into()),
        };
        let status = field(data, "status")?;
        let value = data["value"].as_str();
        let http_status = value
            .and_then(|value| value.parse::<u16>().ok())
            .is_some_and(|value| (100..=599).contains(&value));
        if !match (kind, status) {
            ("version", "Available") => value.is_some_and(valid_build_identifier),
            ("endpoint", "Available") | (_, "HTTP failure") => http_status,
            (_, "Unavailable") => value.is_none(),
            _ => false,
        } {
            return Err("Invalid environment check result.".into());
        }
        let row = self
            .catalog
            .get("endpoints")
            .into_iter()
            .flatten()
            .find(|row| row.get("id").is_some_and(|candidate| candidate == id))
            .ok_or("The checked record no longer exists.")?;
        let label = row.get("title").cloned();
        if kind == "version" {
            let configuration = self
                .catalog
                .get_mut("configuration")
                .into_iter()
                .flatten()
                .find(|row| {
                    row.get("versionEndpoint")
                        .is_some_and(|endpoint| endpoint == id)
                })
                .ok_or("Choose a configured version endpoint.")?;
            if let Some(build) = value.filter(|_| status == "Available") {
                if configuration.get("value").map(String::as_str) != Some(build) {
                    configuration.insert("value".into(), build.into());
                    self.environment_changed("configuration");
                }
            }
        }
        let at = now();
        self.environment_checks.push(json!({
            "id":id, "kind":kind, "at":at, "status":status, "value":value, "label":label,
            "actor":data["actor"],
        }));
        if self.environment_checks.len() > HISTORY_LIMIT {
            self.environment_checks.remove(0);
        }
        Ok(())
    }

    pub(super) fn environment_snapshot(&self, data: &V) -> Result<(Option<V>, Option<String>)> {
        let device = data
            .get("deviceId")
            .map(|_| field(data, "deviceId"))
            .transpose()?;
        let target = device
            .map(|id| {
                self.catalog
                    .get("devices")
                    .into_iter()
                    .flatten()
                    .find(|row| row.get("id").is_some_and(|candidate| candidate == id))
                    .ok_or("Unknown device or browser.")
            })
            .transpose()?;
        let explicit = data
            .get("environmentId")
            .map(|_| field(data, "environmentId"))
            .transpose()?;
        let target_env = target
            .and_then(|row| row.get("environment"))
            .map(String::as_str)
            .filter(|s| !s.is_empty());
        if explicit
            .zip(target_env)
            .is_some_and(|(env, target)| env != target)
        {
            return Err("Choose a browser or device from the selected environment.".into());
        }
        let env = explicit.or(target_env);
        let configuration = env
            .map(|id| {
                self.catalog
                    .get("configuration")
                    .into_iter()
                    .flatten()
                    .find(|row| row.get("id").is_some_and(|candidate| candidate == id))
                    .ok_or("Unknown environment.")
            })
            .transpose()?;
        let contents = configuration.map(|row| {
            let items = |section: &str| self.catalog.get(section).into_iter().flatten()
                .filter(|entry|entry.get("environment").map(String::as_str)==env)
                .map(|entry|match section {
                    "tools" | "dependencies" => json!({"id":entry.get("id"),"title":entry.get("title"),"status":entry.get("status"),"version":entry.get("value")}),
                    _ => json!({"id":entry.get("id"),"title":entry.get("title"),"status":entry.get("status")}),
                }).collect::<Vec<_>>();
            json!({
                "id":env,"name":row.get("title"),"tier":row.get("status"),"build":row.get("value"),
                "variables":items("variables"),"endpoints":items("endpoints"),
                "dependencies":items("dependencies"),"tools":items("tools"),
            })
        });
        let snapshot = if let Some(target) = target {
            let mut item = contents.unwrap_or_else(|| json!({}));
            item["device"] = json!({"id":device,"name":target.get("title"),"platform":target.get("status"),"version":target.get("value")});
            Some(item)
        } else {
            contents
        };
        Ok((snapshot, device.map(str::to_owned)))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn environment_checks_archive_configuration_without_secrets() {
        let mut state = State::default();
        state.save_catalog(&json!({"section":"configuration", "rows":[
            {"id":"7398b921-7786-4dae-8798-c528671d1342","title":"Test","status":"Local","notes":"fixture"}
        ]})).unwrap();
        let id = "7398b921-7786-4dae-8798-c528671d1342";
        state.save_catalog(&json!({"section":"variables", "rows":[
            {"id":"f0799c48-70f5-4bf3-b6d4-42d8f18a3303","title":"API_TOKEN","environment":id,"notes":"fixture","value":"env.TEST_FIXTURE_TOKEN"}
        ]})).unwrap();
        let (snapshot, _) = state
            .environment_snapshot(&json!({"environmentId":id}))
            .unwrap();
        let snapshot = snapshot.unwrap();
        assert_eq!(snapshot["variables"][0]["title"], "API_TOKEN");
        assert!(snapshot["variables"][0].get("value").is_none());
        state.catalog.get_mut("configuration").unwrap()[0].insert("title".into(), "Renamed".into());
        assert_eq!(snapshot["name"], "Test");
    }

    #[test]
    fn environment_checks_invalidate_readiness_and_exceptions() {
        let mut state = State {
            ready: true,
            readiness_override: Some(json!({"reason":"Fixture"})),
            environment_checks: vec![json!({"id":"example","status":"Available"})],
            ..Default::default()
        };
        state.environment_changed("endpoints");
        assert!(!state.ready);
        assert!(state.readiness_override.is_none());
        assert_eq!(state.environment_checks[0]["stale"], true);
        assert_eq!(state.readiness_history[0]["action"], "Invalidated");
    }

    #[test]
    fn environment_checks_record_discovered_build_and_preserve_current_result() {
        let mut state = State::default();
        let id = "7398b921-7786-4dae-8798-c528671d1342";
        let endpoint = "f0799c48-70f5-4bf3-b6d4-42d8f18a3303";
        let config =
            json!({"id":id,"title":"Test","status":"Local","notes":"fixture","value":"qa-001"});
        state
            .save_catalog(&json!({"section":"configuration","rows":[config]}))
            .unwrap();
        state
            .save_catalog(&json!({"section":"endpoints","rows":[{
                "id":endpoint,"title":"Version","status":"HTTP","environment":id,
                "value":"http://127.0.0.1/version","notes":"fixture"
            }]}))
            .unwrap();
        let mut linked = config;
        linked["versionEndpoint"] = json!(endpoint);
        state
            .save_catalog(&json!({"section":"configuration","rows":[linked]}))
            .unwrap();
        state.ready = true;
        state
            .environment_event(&json!({
                "id":endpoint,"kind":"version","status":"Available","value":"qa-002"
            }))
            .unwrap();
        assert_eq!(state.catalog["configuration"][0]["value"], "qa-002");
        assert_eq!(state.environment_checks[0]["value"], "qa-002");
        assert!(state.environment_checks[0].get("stale").is_none());
        assert!(!state.ready);
    }
}
