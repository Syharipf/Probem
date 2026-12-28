//! One authorization matrix for every transport and side-effecting path.
//! Unknown actions and roles are denied. Callers must run `require` before
//! touching files, runners, the database or a remote request.
use crate::domain::Result;

pub const ROLES: [&str; 5] = ["lead", "tester", "developer", "pm", "viewer"];
pub const OWNER: &str = "owner";
pub const PERSONAL: &str = "personal";

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Channel {
    Desktop,
    Host,
    Mcp,
    Ci,
}

impl Channel {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Desktop => "desktop",
            Self::Host => "host",
            Self::Mcp => "mcp",
            Self::Ci => "ci",
        }
    }
}

pub fn valid_role(role: &str) -> bool {
    ROLES.contains(&role)
}

pub fn is_lead(role: &str) -> bool {
    matches!(role, PERSONAL | OWNER | "lead")
}

pub fn is_tester(role: &str) -> bool {
    is_lead(role) || role == "tester"
}

pub fn can_manage_runner_images(role: &str) -> bool {
    matches!(role, PERSONAL | OWNER)
}

pub fn role_set(role: &str) -> Vec<&'static str> {
    match role {
        PERSONAL | OWNER => ROLES.to_vec(),
        "lead" => vec!["lead"],
        "tester" => vec!["tester"],
        "developer" => vec!["developer"],
        "pm" => vec!["pm"],
        "viewer" => vec!["viewer"],
        _ => vec![],
    }
}

/// Capability names are the operation names already used by the desktop, Host
/// and MCP entrypoints. New operations must be added explicitly.
pub fn allowed(role: &str, action: &str, channel: Channel) -> bool {
    if role == "delegated_lead" {
        return !matches!(
            action,
            "accounts"
                | "add_account"
                | "remove_account"
                | "add_member"
                | "remove_member"
                | "set_role"
                | "delegate_lead"
                | "clear_delegation"
                | "invite_create"
                | "invite_revoke"
        ) && allowed("lead", action, channel);
    }
    if !valid_role(role) && !matches!(role, PERSONAL | OWNER) {
        return false;
    }
    if channel == Channel::Mcp {
        return mcp_allowed(role, action);
    }
    if channel == Channel::Ci {
        return matches!(action, "import" | "read" | "version") && is_tester(role);
    }
    if channel == Channel::Host && !host_action(action) {
        return false;
    }
    match action {
        "read" | "version" | "trace_previous" | "coverage_trend" | "closure_inspect"
        | "mcp_setup" | "mcp_status" | "mcp_issue" | "mcp_revoke" | "change_password" | "access" | "logout"
        | "session_resume" | "notifications" | "notification_dismiss" => true,
        "assignable_members" => is_tester(role),
        "preview_attachment" | "download_attachment" | "download_stage" => {
            channel == Channel::Desktop
        }
        "export_requirements_file"
        | "export_evidence_bundle"
        | "download_source_report"
        | "download_report_artifact"
        | "source_reports"
        | "report_artifacts" => channel == Channel::Desktop && is_tester(role),
        "ci_issue" | "ci_revoke" => channel == Channel::Desktop && is_tester(role),
        "accounts" => matches!(role, OWNER | "lead"),
        "risk_endorse" => matches!(role, OWNER | "pm" | "lead"),
        "closure_approval" => is_lead(role) || role == "pm",
        "set_role" => role == OWNER && channel == Channel::Desktop,
        "http_test" | "http_request_save" => role == PERSONAL && channel == Channel::Desktop,
        "plan"
        | "scope"
        | "planning"
        | "planning_comment"
        | "planning_template"
        | "catalog"
        | "requirement"
        | "requirements_bulk"
        | "requirements_import"
        | "case"
        | "case_update"
        | "case_batch"
        | "revise"
        | "risk_from_defect"
        | "manual"
        | "import"
        | "environment_event"
        | "environment_probe"
        | "environment_inspect"
        | "import_preview"
        | "run_create"
        | "run_update"
        | "run_draft"
        | "defect_update"
        | "closure_lesson"
        | "evidence_correct"
        | "finding_files"
        | "defect"
        | "attach_finding"
        | "attach_requirement"
        | "paste_evidence"
        | "unused_attachments"
        | "import_requirements_file"
        | "import_case_file" => is_tester(role),
        "transition" => is_lead(role) || matches!(role, "developer" | "tester"),
        "delete_unused_attachments" => is_lead(role),
        "requirement_delete" => matches!(role, "lead" | OWNER),
        "approve" | "ready" | "waive" | "sign" | "restore" | "risk_accept" | "planning_approve"
        | "readiness_override" | "closure_settings" | "invalidate" | "snapshot" | "backup"
        | "assurance_approve" => is_lead(role),
        "assurance" => is_tester(role) || role == "developer" || role == "pm",
        "export" => is_tester(role) && channel == Channel::Desktop,
        "draft" => is_tester(role),
        "run" | "cancel" | "runner_status" => {
            is_tester(role) && channel != Channel::Host && channel != Channel::Mcp
        }
        "runner_images" | "runner_device_status" | "runner_pin" | "runner_unpin" => {
            can_manage_runner_images(role) && channel == Channel::Desktop
        }
        "repositories" | "link_repository" | "unlink_repository" | "repository_config"
        | "repository_run" => role == PERSONAL,
        "local_ci" => channel == Channel::Desktop,
        "automation_scan" | "automation_open" => is_tester(role) && channel == Channel::Desktop,
        "closure_backup_export" | "closure_backup_verify" => {
            is_lead(role) && channel == Channel::Desktop
        }
        "host_start" | "host_stop" | "host_status" | "invite_create" | "invite_list"
        | "invite_revoke" => is_lead(role) && channel == Channel::Desktop,
        "setup" => role == PERSONAL && channel == Channel::Desktop,
        "add_account" | "remove_account" | "add_member" | "remove_member" | "delegate_lead"
        | "clear_delegation" => {
            matches!(role, "lead" | OWNER)
        }
        "audit" => is_lead(role),
        _ => false,
    }
}

fn host_action(action: &str) -> bool {
    matches!(
        action,
        "access"
            | "session_resume"
            | "mcp_status"
            | "mcp_issue"
            | "mcp_revoke"
            | "accounts"
            | "add_account"
            | "remove_account"
            | "change_password"
            | "logout"
            | "version"
            | "read"
            | "assignable_members"
            | "notifications"
            | "notification_dismiss"
            | "plan"
            | "scope"
            | "planning"
            | "planning_approve"
            | "planning_comment"
            | "planning_template"
            | "catalog"
            | "requirement"
            | "requirement_delete"
            | "requirements_bulk"
            | "case"
            | "case_update"
            | "case_batch"
            | "manual"
            | "defect"
            | "defect_update"
            | "transition"
            | "approve"
            | "ready"
            | "risk_accept"
            | "risk_endorse"
            | "risk_from_defect"
            | "trace_previous"
            | "coverage_trend"
            | "assurance"
            | "closure_approval"
            | "environment_event"
    )
}

/// MCP is deliberately narrower than the browser/desktop surface.
fn mcp_allowed(role: &str, action: &str) -> bool {
    match action {
        "read" | "version" | "trace_previous" | "coverage_trend" | "closure_inspect" => true,
        "transition" => is_lead(role) || role == "developer",
        "requirement" | "planning" | "case" | "catalog" | "manual" => is_tester(role),
        _ => false,
    }
}

pub fn require(role: &str, action: &str, channel: Channel) -> Result<()> {
    if allowed(role, action, channel) {
        return Ok(());
    }
    let reason = if !valid_role(role) && !matches!(role, PERSONAL | OWNER) {
        "Unknown project role"
    } else if channel == Channel::Mcp {
        "This action is unavailable through MCP for your role"
    } else if channel == Channel::Host && !host_action(action) {
        "This action runs only in the local desktop app"
    } else if action == "sign" {
        "Only a QA Lead can sign a release"
    } else if action == "risk_endorse" {
        "A risk endorsement needs a PM or an authorized second reviewer"
    } else {
        "This action is unavailable for your project role"
    };
    Err(reason.into())
}

/// Stateful gates that must run before side effects. Return an actionable
/// denial instead of silently continuing.
pub fn require_state(
    role: &str,
    action: &str,
    channel: Channel,
    signed: bool,
    approved: bool,
) -> Result<()> {
    require(role, action, channel)?;
    let write = !matches!(
        action,
        "read"
            | "version"
            | "notifications"
            | "notification_dismiss"
            | "assignable_members"
            | "trace_previous"
            | "coverage_trend"
            | "closure_inspect"
            | "export"
            | "download_stage"
            | "download_attachment"
            | "download_source_report"
            | "download_report_artifact"
            | "preview_attachment"
            | "export_requirements_file"
            | "export_evidence_bundle"
            | "mcp_status"
            | "mcp_issue"
            | "mcp_revoke"
            | "change_password"
            | "accounts"
            | "access"
            | "logout"
            | "audit"
    );
    if signed && write && channel != Channel::Desktop {
        return Err(
            "The release is signed. Start another revision before changing remote data.".into(),
        );
    }
    if approved
        && write
        && is_tester(role)
        && channel == Channel::Mcp
        && !matches!(action, "transition" | "manual")
    {
        return Err("This baseline is protected. Review changes in the desktop app.".into());
    }
    Ok(())
}

pub fn actions() -> &'static [&'static str] {
    &[
        "read",
        "version",
        "assignable_members",
        "notifications",
        "notification_dismiss",
        "trace_previous",
        "coverage_trend",
        "closure_inspect",
        "download_stage",
        "preview_attachment",
        "download_attachment",
        "download_source_report",
        "download_report_artifact",
        "export_requirements_file",
        "export_evidence_bundle",
        "source_reports",
        "report_artifacts",
        "mcp_setup",
        "mcp_status",
        "mcp_issue",
        "mcp_revoke",
        "ci_issue",
        "ci_revoke",
        "change_password",
        "accounts",
        "access",
        "owner_status",
        "logout",
        "plan",
        "scope",
        "planning",
        "planning_comment",
        "planning_template",
        "catalog",
        "requirement",
        "requirements_bulk",
        "requirements_import",
        "case",
        "case_update",
        "case_batch",
        "revise",
        "risk_from_defect",
        "manual",
        "http_test",
        "http_request_save",
        "import",
        "environment_event",
        "environment_probe",
        "environment_inspect",
        "import_preview",
        "run_create",
        "run_update",
        "run_draft",
        "defect_update",
        "closure_lesson",
        "evidence_correct",
        "finding_files",
        "defect",
        "transition",
        "attach_finding",
        "attach_requirement",
        "paste_evidence",
        "unused_attachments",
        "delete_unused_attachments",
        "import_requirements_file",
        "import_case_file",
        "requirement_delete",
        "approve",
        "ready",
        "waive",
        "sign",
        "restore",
        "risk_accept",
        "planning_approve",
        "readiness_override",
        "closure_settings",
        "closure_approval",
        "invalidate",
        "snapshot",
        "backup",
        "export",
        "draft",
        "run",
        "cancel",
        "runner_images",
        "runner_status",
        "runner_device_status",
        "runner_pin",
        "runner_unpin",
        "repositories",
        "link_repository",
        "unlink_repository",
        "repository_config",
        "repository_run",
        "automation_scan",
        "automation_open",
        "local_ci",
        "closure_backup_export",
        "closure_backup_verify",
        "host_start",
        "host_stop",
        "host_status",
        "invite_create",
        "invite_list",
        "invite_revoke",
        "setup",
        "add_account",
        "remove_account",
        "set_role",
        "add_member",
        "remove_member",
        "delegate_lead",
        "clear_delegation",
        "risk_endorse",
        "assurance",
        "audit",
    ]
}

pub fn capabilities(role: &str, channel: Channel) -> Vec<&'static str> {
    actions()
        .iter()
        .copied()
        .filter(|action| allowed(role, action, channel))
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn explicit_deny_default_and_channel_boundaries() {
        for role in [
            PERSONAL,
            OWNER,
            "lead",
            "tester",
            "developer",
            "pm",
            "viewer",
        ] {
            assert!(allowed(role, "read", Channel::Desktop));
            assert!(!allowed(role, "unknown_action", Channel::Desktop));
        }
        for role in ["tester", "developer", "pm", "viewer"] {
            assert!(!allowed(role, "sign", Channel::Desktop));
            assert!(!allowed(role, "restore", Channel::Desktop));
            assert!(!allowed(role, "run", Channel::Host));
            assert!(!allowed(role, "run", Channel::Mcp));
        }
        assert!(!allowed("lead", "sign", Channel::Mcp));
        assert!(!allowed("lead", "backup", Channel::Host));
        assert!(!allowed("viewer", "transition", Channel::Mcp));
        assert!(allowed("developer", "transition", Channel::Mcp));
        assert!(!allowed("developer", "manual", Channel::Mcp));
        assert!(allowed("tester", "manual", Channel::Mcp));
        assert!(allowed("pm", "assurance", Channel::Host));
        assert!(!allowed("pm", "requirement", Channel::Host));
        assert!(allowed("owner", "approve", Channel::Desktop));
        assert!(allowed("owner", "sign", Channel::Desktop));
        assert!(!allowed("owner", "sign", Channel::Host));
    }

    #[test]
    fn signed_and_protected_states_deny_before_side_effects() {
        assert!(require_state("lead", "sign", Channel::Desktop, false, true).is_ok());
        assert!(require_state("lead", "plan", Channel::Host, true, false).is_err());
        assert!(require_state("lead", "plan", Channel::Desktop, true, false).is_ok());
        assert!(require_state("tester", "requirement", Channel::Mcp, false, true).is_err());
        assert!(require_state("tester", "manual", Channel::Mcp, false, true).is_ok());
        assert!(require_state("developer", "transition", Channel::Mcp, false, true).is_ok());
    }

    #[test]
    fn capabilities_are_role_and_channel_specific() {
        let viewer = capabilities("viewer", Channel::Desktop);
        assert!(viewer.contains(&"read"));
        assert!(!viewer.contains(&"approve"));
        assert!(!capabilities("developer", Channel::Mcp).contains(&"manual"));
        assert!(capabilities("owner", Channel::Mcp).contains(&"manual"));
        assert!(!capabilities("lead", Channel::Host).contains(&"run"));
        assert_eq!(role_set("owner"), ROLES.to_vec());
        assert_eq!(role_set("pm"), vec!["pm"]);
    }
}
