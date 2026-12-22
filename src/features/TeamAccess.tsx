import { useState, useEffect } from "react";

import type { Payload, Session } from "../workspace";
import type { Store } from "./requirements/model";
import { SideEditor } from "./SideEditor";

type Member = { username: string; role: string; builtin: boolean };
export const labels: Record<string, string> = {
  lead: "QA Lead",
  tester: "Tester",
  developer: "Developer",
  viewer: "Viewer",
};
export function TeamAccess({
  close,
  sharing,
  request,
  session,
  change,
  disabled,
}: {
  close: () => void;
  sharing?: () => void;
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
  const lead = session.role === "lead";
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
        {sharing && (
          <section className="teamInvite">
            <h2>Invite by link</h2>
            <p>
              Choose a role and share a single-use link. Guests can join without
              a password.
            </p>
            <button
              className="primary"
              disabled={busy || disabled}
              onClick={sharing}
            >
              Host workspace
            </button>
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
            <dd>Triage defects and mark fixes ready for retest.</dd>
            <dt>Viewer</dt>
            <dd>Read project data without making changes.</dd>
          </dl>
        </section>
        {lead && (
          <section>
            <h2>Local accounts · {members.length}</h2>
            <p>Password access for this project folder.</p>
            <div className="teamAccounts">
              {members.map((m) => (
                <div className="teamMember" key={m.username}>
                  <b>{m.username}</b>
                  <span>{labels[m.role]}</span>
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
        <details>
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
                      <option value="developer">Developer</option>
                      <option value="viewer">Viewer</option>
                      <option value="tester">Tester</option>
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
        </details>
      </div>
    </SideEditor>
  );
}
