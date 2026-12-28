export type AccessPermission = {
  action: string;
  label: string;
  allowed: boolean;
  reason?: string;
};

export type AccessGrant = {
  username: string;
  roles: string[];
  project: string;
  channel: string;
  delegatedUntil: number | null;
  permissions: AccessPermission[];
};

const text = (value: unknown, field: string) => {
  if (typeof value !== "string" || !value.trim())
    throw new Error(`Access response is missing ${field}.`);
  return value.trim();
};

export function parseAccess(value: unknown): AccessGrant {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw new Error("Access response is not an object.");
  const source = value as Record<string, unknown>;
  if (!Array.isArray(source.roles) || source.roles.some((role) => typeof role !== "string"))
    throw new Error("Access response has invalid roles.");
  if (!Array.isArray(source.permissions))
    throw new Error("Access response is missing permissions.");
  const until = source.delegatedUntil;
  if (until !== undefined && until !== null && (typeof until !== "number" || !Number.isFinite(until)))
    throw new Error("Access response has an invalid delegation expiry.");
  const permissions = source.permissions.map((entry, index) => {
    if (!entry || typeof entry !== "object" || Array.isArray(entry))
      throw new Error(`Access permission ${index + 1} is invalid.`);
    const row = entry as Record<string, unknown>;
    if (typeof row.allowed !== "boolean")
      throw new Error(`Access permission ${index + 1} is missing allowed.`);
    const reason = typeof row.reason === "string" ? row.reason.trim() : "";
    return {
      action: text(row.action, "a permission action"),
      label: text(row.label, "a permission label"),
      allowed: row.allowed,
      ...(reason ? { reason } : {}),
    };
  });
  return {
    username: text(source.username, "a username"),
    roles: source.roles.map((role) => role.trim()).filter(Boolean),
    project: text(source.project, "a project"),
    channel: text(source.channel, "a channel"),
    delegatedUntil: until ?? null,
    permissions,
  };
}

export type Delegation =
  | { state: "none" }
  | { state: "active" | "expired"; at: Date };

export function delegationAt(
  until: number | null | undefined,
  now = Date.now(),
): Delegation {
  if (until === null || until === undefined || !Number.isFinite(until))
    return { state: "none" };
  // Accept Unix seconds or epoch milliseconds from the workspace server.
  const ms = until < 1e11 ? until * 1000 : until;
  if (!Number.isFinite(ms) || ms <= 0) return { state: "none" };
  return { state: ms > now ? "active" : "expired", at: new Date(ms) };
}

// Temporary workspaces have no workspace server, so their grants are explicitly sample data.
export function temporaryAccess(project = "Temporary workspace"): AccessGrant {
  return {
    username: "Personal",
    roles: ["personal"],
    project,
    channel: "desktop",
    delegatedUntil: null,
    permissions: [
      {
        action: "project.read",
        label: "View project data",
        allowed: true,
      },
      {
        action: "requirement.write",
        label: "Edit requirements and test cases",
        allowed: true,
      },
      {
        action: "access.manage",
        label: "Manage team access",
        allowed: false,
        reason:
          "Temporary workspaces are not shared. Save the project to a folder to invite team members.",
      },
      {
        action: "release.sign",
        label: "Sign a release",
        allowed: false,
        reason:
          "Release sign-off needs a saved project and a QA Lead role from the workspace server.",
      },
    ],
  };
}
