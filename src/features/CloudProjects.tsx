import { ProgressOverview, sharedSummary } from "./ProgressOverview";
import { useEffect, useState, useRef, useId } from "react";
import {
  cloudStatus,
  rpc,
  signOut,
  watchChanges,
  type CloudStatus,
} from "./cloudTransport";
import { ArrowLeft, ChevronRight, RefreshCw, X } from "lucide-react";
import type { Workspace } from "../workspace";
import type { StageDocument } from "./stlcDocuments";
import { cloudReports, isCloudReports } from "./cloudReports";
import { CloudLogin } from "./CloudLogin";
import "./cloudProjects.css";
import { SharedWork, type Collaboration } from "./SharedWork";

import { InviteLinks, JoinLink, pendingInvite, roles } from "./InviteLinks";
type Role = keyof typeof roles;
type Project = { id: string; name: string; version: number; role: Role };
type Hub = { projects: Project[]; invites: Omit<Project, "version">[] };
type Access = { email: string; role: Role };
type Shared = Project &
  Partial<Collaboration> & {
    reports: StageDocument[];
    members: Access[];
    pending: Access[];
    notes: { author: Role; kind: string; text: string; at: string }[];
  };
const actions = { lead: "review", developer: "fix", tester: "test" } as const;
function Reports({ reports }: { reports: StageDocument[] }) {
  const [index, select] = useState(-1);
  if (!isCloudReports(reports))
    return <p role="alert">Unsupported report format.</p>;
  const doc = reports[index] ?? reports[0];
  return (
    <>
      <div className="cloudTabs">
        <button
          type="button"
          aria-pressed={index === -1}
          onClick={() => select(-1)}
        >
          Overview
        </button>
        {reports.map((d, i) => (
          <button
            type="button"
            key={d.stage}
            aria-pressed={index === i}
            onClick={() => select(i)}
          >
            {d.stage}
          </button>
        ))}
      </div>
      <small>
        Revision {doc.revision} · {new Date(doc.generatedAt).toLocaleString()} ·{" "}
        {doc.redacted ? "Titles hidden" : "Selected titles visible"}
      </small>
      {index === -1 ? (
        <ProgressOverview summary={sharedSummary(reports)} />
      ) : (
        doc.sections.map((s) => (
          <details key={s.name}>
            <summary>
              {s.name} · {s.rows.length}
            </summary>
            {s.rows.map((row, i) => (
              <dl key={i}>
                {Object.entries(row).map(([field, value]) => (
                  <div key={field}>
                    <dt>{field}</dt>
                    <dd>{String(value)}</dd>
                  </div>
                ))}
              </dl>
            ))}
          </details>
        ))
      )}
    </>
  );
}

type Source = { id: string; name: string; workspace: Workspace };
export function CloudProjects({
  status,
  update,
  close,
  source,
}: {
  status: CloudStatus;
  update: (s: CloudStatus) => void;
  close: () => void;
  source?: Source;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const title = useId();
  const [busy, setBusy] = useState(false);
  const [error, fail] = useState("");
  const [hub, setHub] = useState<Hub>();
  const [current, setCurrent] = useState<Shared>();
  const [preview, setPreview] = useState<StageDocument[]>();
  const [viaLink, chooseLink] = useState(true);
  const [remove, confirm] = useState("");
  const { user } = status;
  const binding = JSON.stringify(["probem.share", user?.email, source?.id]);
  const [linked, link] = useState<string | null>(null);
  const [signal, bump] = useState(0);
  const [connection, setConnection] = useState("Connecting…");
  const seen = useRef(-1);
  const openId = current?.id;
  useEffect(() => {
    if (!user) return;
    seen.current = -1;
    return watchChanges(() => bump((n) => n + 1), setConnection);
  }, [user?.email]);
  useEffect(() => {
    if (!user || busy || preview || seen.current === signal) return;
    let active = true;
    async function sync() {
      try {
        const next = await rpc<Hub>("hub");
        if (!active) return;
        setHub(next);
        if (source) link(localStorage.getItem(binding));
        if (openId) {
          if (!next.projects.some((p) => p.id === openId)) {
            back();
            fail("This project is no longer shared with you.");
          } else {
            const data = await rpc<Shared>("open", { p_id: openId });
            if (active) setCurrent(data);
          }
        }
      } catch (e) {
        if (!active) return;
        setCurrent(undefined);
        setHub(undefined);
        fail(String(e));
        const latest = await cloudStatus().catch(() => null);
        if (active && latest && !latest.user) update(latest);
      } finally {
        if (active) seen.current = signal;
      }
    }
    void sync();
    return () => {
      active = false;
    };
  }, [signal, openId, busy, preview, user?.email, binding]);
  const project = hub?.projects.find(
    (p) => p.id === linked && p.role === "owner",
  );
  useEffect(() => {
    const d = dialog.current!;
    d.showModal();
    return () => d.close();
  }, []);
  async function run(action: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    fail("");
    try {
      await action();
    } catch (e) {
      fail(String(e));
      const latest = await cloudStatus().catch(() => null);
      if (latest && !latest.user) {
        update(latest);
        setCurrent(undefined);
        setHub(undefined);
        setPreview(undefined);
      }
    } finally {
      setBusy(false);
    }
  }
  async function refresh() {
    setHub(await rpc<Hub>("hub"));
    if (source) link(localStorage.getItem(binding));
  }

  async function open(id: string) {
    const data = await rpc<Shared>("open", { p_id: id });
    setCurrent(data);
    confirm("");
    setPreview(undefined);
  }
  function back() {
    setCurrent(undefined);
    setPreview(undefined);
    confirm("");
    fail("");
  }
  async function publish(data: FormData) {
    if (!source || !preview) return;
    const id = await rpc<string>("publish", {
      p_id: project?.id ?? null,
      p_name: data.get("name"),
      p_version: project?.version ?? 0,
      p_reports: preview,
    });
    localStorage.setItem(binding, id);
    link(id);
    setPreview(undefined);
    await refresh();
    await open(id);
  }
  function mutate(
    action: string,
    args: Record<string, unknown>,
    form?: HTMLFormElement | (() => void),
  ) {
    if (!current) return;
    const id = current.id;
    void run(async () => {
      await rpc(action, { p_id: id, ...args });
      if (typeof form === "function") form();
      else form?.reset();
      await open(id);
    });
  }
  const heading = !user
    ? "Sign in"
    : preview
      ? "Review before sharing"
      : (current?.name ?? "Shared projects");
  return (
    <dialog
      className="cloudDialog"
      ref={dialog}
      data-login={!user}
      aria-labelledby={title}
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) close();
      }}
    >
      <header>
        {(current || preview) && (
          <button disabled={busy} aria-label="Back" onClick={back}>
            <ArrowLeft />
          </button>
        )}
        <div>
          <h2 id={title}>{heading}</h2>
          {user && (
            <small>
              {user.email} · {connection}
              {current ? " · " + roles[current.role] : ""}
            </small>
          )}
        </div>
        {user && !preview && (
          <button
            disabled={busy}
            aria-label="Refresh"
            onClick={() =>
              void run(async () => {
                await refresh();
                if (current) await open(current.id);
              })
            }
          >
            <RefreshCw />
          </button>
        )}
        <button disabled={busy} aria-label="Close" onClick={close}>
          <X />
        </button>
      </header>
      <div className="cloudBody">
        {error && <p role="alert">{error}</p>}
        {!user ? (
          <>
            {pendingInvite() && (
              <p>Sign in to review your project invitation.</p>
            )}
            <CloudLogin
              configured={status.configured}
              onBusy={setBusy}
              onSignedIn={(u) => {
                fail("");
                update({ ...status, user: u });
              }}
            />
          </>
        ) : (
          <fieldset disabled={busy}>
            {busy && <small role="status">Working…</small>}
            {preview && source ? (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const form = new FormData(e.currentTarget);
                  void run(() => publish(form));
                }}
              >
                <label>
                  Shared project name
                  <input
                    required
                    name="name"
                    maxLength={256}
                    defaultValue={project?.name ?? source.name}
                  />
                </label>
                <p>
                  Members see the project name and the six reports below. Source
                  files, attachments and raw evidence stay on this device.
                  Publish again to share later changes.
                </p>
                <label className="cloudToggle">
                  <input
                    type="checkbox"
                    checked={!preview[0].redacted}
                    onChange={(e) =>
                      setPreview(
                        cloudReports(
                          source.workspace,
                          source.name,
                          !e.target.checked,
                        ),
                      )
                    }
                  />
                  Include selected titles. Check them for sensitive information.
                </label>
                <Reports reports={preview} />
                <button className="primary">
                  {project ? "Publish update" : "Publish as owner"}
                </button>
              </form>
            ) : current ? (
              <>
                {current.role === "owner" && (
                  <>
                    <h3>Invite member</h3>
                    <div className="cloudTabs">
                      <button
                        aria-pressed={viaLink}
                        onClick={() => chooseLink(true)}
                      >
                        Invite link
                      </button>
                      <button
                        aria-pressed={!viaLink}
                        onClick={() => chooseLink(false)}
                      >
                        Email invitation
                      </button>
                    </div>
                    {viaLink ? (
                      <InviteLinks key={current.id} project={current.id} />
                    ) : (
                      <>
                        <form
                          className="cloudRow"
                          onSubmit={(e) => {
                            e.preventDefault();
                            const f = e.currentTarget;
                            const data = new FormData(f);
                            mutate(
                              "invite",
                              {
                                p_email: data.get("email"),
                                p_role: data.get("role"),
                              },
                              f,
                            );
                          }}
                        >
                          <input
                            aria-label="Email"
                            name="email"
                            type="email"
                            placeholder="Email address"
                            maxLength={254}
                            required
                          />
                          <select
                            name="role"
                            aria-label="Role"
                            defaultValue="developer"
                          >
                            {(
                              ["developer", "tester", "lead", "viewer"] as const
                            ).map((r) => (
                              <option key={r} value={r}>
                                {roles[r]}
                              </option>
                            ))}
                          </select>
                          <button className="primary">Invite member</button>
                        </form>
                        <p>
                          Invitations appear in Probem when the recipient signs
                          in with the verified email address. No email is sent.
                        </p>
                      </>
                    )}
                    {[...current.members, ...current.pending].map((m) => (
                      <div className="cloudRow" key={m.email}>
                        <div>
                          {m.email}
                          <small>
                            {roles[m.role]} ·{" "}
                            {current.pending.includes(m) ? "Pending" : "Member"}
                          </small>
                        </div>
                        {remove === m.email ? (
                          <>
                            <button onClick={() => confirm("")}>Cancel</button>
                            <button
                              onClick={() =>
                                mutate("revoke", { p_email: m.email })
                              }
                            >
                              Confirm removal
                            </button>
                          </>
                        ) : (
                          <button onClick={() => confirm(m.email)}>
                            Revoke
                          </button>
                        )}
                      </div>
                    ))}
                  </>
                )}
                {current.board && current.activity ? (
                  <SharedWork
                    key={current.id + current.role}
                    project={current.id}
                    role={current.role}
                    version={current.version}
                    board={current.board}
                    activity={current.activity}
                    mutate={mutate}
                  />
                ) : (
                  <p>
                    Apply the hybrid migration to enable shared defects and
                    cloud MCP.
                  </p>
                )}
                <h3>Published STLC reports</h3>
                <Reports reports={current.reports} />
                <h3>Team notes</h3>
                {current.notes.map((n, i) => (
                  <article key={i}>
                    <small>
                      {roles[n.author]} · {n.kind} ·{" "}
                      {new Date(n.at).toLocaleString()}
                    </small>
                    <p>{n.text}</p>
                  </article>
                ))}
                {!current.notes.length && <p>No notes yet.</p>}
                {current.role !== "viewer" && (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      const f = e.currentTarget;
                      const data = new FormData(f);
                      mutate(
                        "note",
                        {
                          p_kind: data.get("kind"),
                          p_text: data.get("message"),
                        },
                        f,
                      );
                    }}
                  >
                    <label>
                      Note type
                      <select name="kind">
                        {(current.role === "owner"
                          ? Object.values(actions)
                          : [actions[current.role]]
                        ).map((kind) => (
                          <option key={kind}>{kind}</option>
                        ))}
                      </select>
                    </label>
                    <textarea
                      name="message"
                      aria-label="Team note"
                      maxLength={4000}
                      required
                      placeholder="Visible to all members. Keep credentials and private data out of notes."
                    />
                    <button className="primary">Post note</button>
                  </form>
                )}
                {current.role === "owner" &&
                  (remove === "project" ? (
                    <div className="cloudRow">
                      <p>
                        Delete cloud reports, shared evidence, notes, tokens and
                        access for everyone? Local files are unchanged.
                      </p>
                      <button onClick={() => confirm("")}>Cancel</button>
                      <button
                        onClick={() =>
                          void run(async () => {
                            await rpc("unpublish", { p_id: current.id });
                            if (linked === current.id)
                              localStorage.removeItem(binding);
                            back();
                            await refresh();
                          })
                        }
                      >
                        Delete shared project
                      </button>
                    </div>
                  ) : (
                    <button
                      className="stopSharing"
                      onClick={() => confirm("project")}
                    >
                      Stop sharing
                    </button>
                  ))}
              </>
            ) : (
              <>
                <JoinLink
                  key={user.email}
                  joined={(id) =>
                    run(async () => {
                      await refresh();
                      await open(id);
                    })
                  }
                />
                {source && hub && (
                  <div className="cloudRow">
                    <div>
                      <strong>{source.name}</strong>
                      <small>
                        {project
                          ? "Connected to " + project.name
                          : "Local folder · Not shared by this account"}
                      </small>
                    </div>
                    <button
                      className="primary"
                      onClick={() =>
                        void run(async () =>
                          setPreview(
                            cloudReports(source.workspace, source.name),
                          ),
                        )
                      }
                    >
                      {project ? "Review update" : "Share project"}
                    </button>
                  </div>
                )}
                {hub && (
                  <>
                    <h3>Invitations</h3>
                    {!hub.invites.length && <p>No pending invitations.</p>}
                    {hub.invites.map((i) => (
                      <div className="cloudRow" key={i.id}>
                        <div>
                          {i.name}
                          <small>{roles[i.role]}</small>
                        </div>
                        {[false, true].map((accept) => (
                          <button
                            key={String(accept)}
                            className={accept ? "primary" : ""}
                            onClick={() =>
                              void run(async () => {
                                await rpc("respond", {
                                  p_invite: i.id,
                                  p_accept: accept,
                                });
                                await refresh();
                              })
                            }
                          >
                            {accept ? "Accept" : "Decline"}
                          </button>
                        ))}
                      </div>
                    ))}
                    {[false, true].map((own) => {
                      const items = hub.projects.filter(
                        (p) => (p.role === "owner") === own,
                      );
                      return (
                        <section key={String(own)}>
                          <h3>{own ? "Owned by me" : "Shared with me"}</h3>
                          {!items.length && <p>No projects yet.</p>}
                          {items.map((p) => (
                            <button
                              className="cloudRow"
                              key={p.id}
                              onClick={() => void run(() => open(p.id))}
                            >
                              <div>
                                {p.name}
                                <small>
                                  {roles[p.role]} · Version {p.version}
                                </small>
                              </div>
                              <ChevronRight />
                            </button>
                          ))}
                        </section>
                      );
                    })}
                  </>
                )}
                <button
                  onClick={() =>
                    void run(async () => {
                      await signOut();
                      update({ ...status, user: null });
                      close();
                    })
                  }
                >
                  Sign out of cloud
                </button>
              </>
            )}
          </fieldset>
        )}
      </div>
    </dialog>
  );
}
