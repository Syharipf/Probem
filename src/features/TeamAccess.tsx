import { useState, useEffect } from "react";

import type { Payload, Session } from "../workspace";
import type { Store } from "./requirements/model";
import { SideEditor } from "./SideEditor";
import { HostInvites } from "./HostControls";

type Member = { username: string; role: string; builtin: boolean; roles?: string[]; temporaryUntil?: number; member?: boolean };
const roleOptions = Object.entries({ lead: "QA Lead", tester: "Tester", developer: "Developer", pm: "Product Manager", viewer: "Viewer" });

export const labels: Record<string, string> = {
  owner: "Installation owner",
  lead: "QA Lead",
  tester: "Tester",
  developer: "Developer",
  viewer: "Viewer",
  pm: "Product Manager",
};
export function TeamAccess({
  close,
  allowInvites,
  request,
  session,
  change,
  disabled,
}: {
  close: () => void;
  allowInvites?: boolean;
  request: NonNullable<Store["file"]>;
  session: Session;
  change: (session?: Session) => void;
  disabled: boolean;
}) {
  const [created, reset] = useState(0);

  const [members, setMembers] = useState<Member[]>([]);
  const [pending, confirmRemoval] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, fail] = useState("");
  const setup = session.role === "personal";
  const lead = session.role === "lead" || session.role === "owner";
  const owner = session.role === "owner";
  useEffect(() => {
    if (!lead) return;
    let live = true;
    request<Member[]>("accounts")
      .then((list) => {
        if (live) setMembers(list ?? []);
      })
      .catch((e) => {
        if (live) fail(String(e));
      });
    return () => {
      live = false;
    };
  }, [lead, request]);
  async function submit(op: string, data: Payload, form?: HTMLFormElement) {
    if (busy || disabled) return;
    setBusy(true);
    fail("");
    try {
      if (op === "setup") {
        const next = await request<Session>(op, data);
        if (next) change(next);
      } else {
        const list = await request<Member[]>(op, data);
        if (list) setMembers(list);
        if (form) reset((n) => n + 1);
        confirmRemoval("");
      }
    } catch (e) {
      fail(String(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <SideEditor
      key={created}
      title="Team access"
      busy={busy}
      close={close}
      error={error}
    >
      <div className="teamAccessPanel">
        {allowInvites && (
          <section className="teamInvite">
            <h2>Invite by link</h2>
            <p>
              Choose a role and share a single-use link. Guests can join without
              a password.
            </p>
            <HostInvites request={request} />
          </section>
        )}
        <section>
          <h2>Project roles</h2>
          <dl className="teamRoles">
            <dt>QA Lead</dt>
            <dd>
              All Tester permissions, plus managing access, approving baselines,
              confirming readiness and signing releases.
            </dd>
            <dt>Tester</dt>
            <dd>Plan and run tests, log defects and verify fixes.</dd>
            <dt>Developer</dt>
            <dd>Triage defects, mark fixes ready for retest and comment on assurance cases.</dd>
            <dt>Product Manager</dt>
            <dd>Read assurance reviews and endorse accepted gaps.</dd>
            <dt>Viewer</dt>
            <dd>Read project data without making changes.</dd>
          </dl>
        </section>
        {lead && (
          <section>
            <h2>Project members · {members.filter((m) => m.member !== false).length}</h2>
            <p>Accounts sign in once. Membership grants access to this project.</p>
            <div className="teamAccounts">
              {members.filter((m) => m.member !== false).map((m) => (
                <div className="teamMember" key={m.username}>
                  <b>{m.username}</b>
                  <span>{(m.roles ?? [m.role]).map((role) => labels[role] ?? role).join(", ")}</span>
                  {m.temporaryUntil && <small>QA Lead until {new Date(m.temporaryUntil * 1000).toLocaleString()}</small>}
                  {!m.builtin && !disabled && (
                    <details>
                      <summary>Manage {m.username}</summary>
                      {owner && <form onSubmit={(event) => {
                        event.preventDefault();
                        const data = new FormData(event.currentTarget);
                        void submit("set_role", { username: m.username, role: data.get("role") });
                      }}>
                        <label>Role for all memberships
                          <select defaultValue={m.role} name="role">
                            {roleOptions.map(([value, text]) => <option key={value} value={value}>{text}</option>)}
                          </select>
                        </label>
                        <button disabled={busy}>Save role</button>
                      </form>}
                      {m.role !== "lead" && (m.temporaryUntil ? (
                        <button disabled={busy} onClick={() => void submit("clear_delegation", {username: m.username})}>End delegation</button>
                      ) : (
                        <form onSubmit={(event) => {
                          event.preventDefault();
                          const data = new FormData(event.currentTarget);
                          void submit("delegate_lead", { username: m.username, minutes: Number(data.get("hours")) * 60 });
                        }}>
                          <label>Delegate QA Lead for hours
                            <input required type="number" name="hours" min={1} max={168} defaultValue={24} />
                          </label>
                          <button disabled={busy}>Delegate QA Lead</button>
                        </form>
                      ))}
                    </details>
                  )}
                  {!m.builtin &&
                    (pending === m.username ? (
                      <>
                        <button
                          disabled={busy}
                          onClick={() => confirmRemoval("")}
                        >
                          Cancel
                        </button>
                        <button
                          disabled={busy || disabled}
                          onClick={() =>
                            submit("remove_account", { username: m.username })
                          }
                        >
                          Confirm removal
                        </button>
                      </>
                    ) : (
                      <button
                        disabled={busy}
                        onClick={() => confirmRemoval(m.username)}
                      >
                        Remove
                      </button>
                    ))}
                </div>
              ))}
            </div>
          </section>
        )}
        {lead && <details>
          <summary>Add an existing account to this project</summary>
          <form onSubmit={(event) => {
            event.preventDefault();
            const form = event.currentTarget;
            void submit("add_member", Object.fromEntries(new FormData(form)), form);
          }}>
            <label>Username<input name="username" required maxLength={48} /></label>
            <button disabled={busy || disabled}>Add member</button>
          </form>
        </details>}
        {(setup || lead) && <details>
          <summary>
            {setup ? "Set up local passwords (optional)" : "Add local account"}
          </summary>
          {setup && (
            <p>
              Use different passwords for lead and tester. You’ll sign in as
              lead. Enabling password access disables repository integration and
              requires an account token for MCP.
            </p>
          )}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const form = e.currentTarget;
              const data = Object.fromEntries(new FormData(form));
              if (setup) data.role = "lead";
              void submit(setup ? "setup" : "add_account", data, form);
            }}
          >
            <fieldset disabled={busy || disabled}>
              {setup ? (
                <label>
                  QA Lead password · username lead
                  <input
                    type="password"
                    required
                    minLength={10}
                    name="lead"
                    autoComplete="new-password"
                  />
                </label>
              ) : (
                <>
                  <label>
                    Username
                    <input
                      name="username"
                      required
                      maxLength={48}
                      autoComplete="off"
                    />
                  </label>
                  <label>
                    Role
                    <select name="role" defaultValue="developer">
                      {roleOptions.map(([value, text]) => <option key={value} value={value}>{text}</option>)}
                    </select>
                  </label>
                </>
              )}
              <label>
                {setup ? "Tester password · username tester" : "Password"}
                <input
                  type="password"
                  name="password"
                  required
                  minLength={10}
                  autoComplete="new-password"
                  placeholder="At least 10 characters"
                />
              </label>
              <button className="primary" disabled={busy || disabled}>
                {busy
                  ? "Saving…"
                  : setup
                    ? "Enable local passwords"
                    : "Create account"}
              </button>
            </fieldset>
          </form>
        </details>}
      </div>
    </SideEditor>
  );
}
