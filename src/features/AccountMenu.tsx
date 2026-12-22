import { registerPasskey, supportsPasskey } from "./passkey";
import { hosted } from "../hosted";
import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  ChevronDown,
  Server,
  Contact,
  KeyRound,
  LogOut,
  Users,
  X,
  Check,
} from "lucide-react";
import type { Session } from "../workspace";
import type { Store } from "./requirements/model";
import { TeamAccess, labels } from "./TeamAccess";
import "./account.css";

const colors = {
  Gold: "#e7bf7c",
  Mint: "#80cfb8",
  Blue: "#96bdf5",
  Lavender: "#c1aff4",
  Rose: "#eca4ae",
};
type Profile = { name: string; color: keyof typeof colors };
function loadProfile(key: string): Profile {
  try {
    const saved = JSON.parse(localStorage.getItem(key) || "null");
    if (typeof saved?.name === "string" && Object.hasOwn(colors, saved.color))
      return saved;
  } catch {
    /* Storage may be disabled. */
  }
  return { name: "", color: "Gold" };
}

export function AccountMenu({
  project,
  projectId,
  slot,
  session,
  request,
  change,
  disabled = false,
}: {
  project: string;
  projectId?: string;
  slot?: HTMLElement;
  session?: Session;
  request?: Store["file"];
  change?: (next?: Session) => void;
  disabled?: boolean;
}) {
  const team = !!session?.token;
  const role = team ? labels[session.role] : "Personal";
  const key = team
    ? JSON.stringify(["probem.profile", projectId, session.username])
    : "probem.profile.personal";
  const [profile, save] = useState(() => ({
    ...loadProfile(key),
    ...(session?.guest ? { name: session.name || "" } : {}),
  }));
  const [draft, edit] = useState(profile);
  const [view, show] = useState<
    "menu" | "team" | "profile" | "password" | "host" | "passkey" | undefined
  >(
    supportsPasskey && session?.guest && !session.passkey
      ? "passkey"
      : undefined,
  );
  const [busy, setBusy] = useState(false);
  const [error, fail] = useState("");
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const id = useId();
  const name = profile.name || session?.username || "Personal";
  const initial = (value: string) =>
    value
      .trim()
      .split(/[\s._-]+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((s) => Array.from(s)[0])
      .join("")
      .toUpperCase() || "?";
  async function enroll() {
    if (!session?.guest || busy || !change) return;
    setBusy(true);
    fail("");
    try {
      await registerPasskey(session.token);
      change({ ...session, passkey: true });
      if (view === "passkey") close();
    } catch (e) {
      fail(
        e instanceof Error && e.name === "NotAllowedError"
          ? "Passkey setup cancelled. Try again from My profile."
          : String(e),
      );
    } finally {
      setBusy(false);
    }
  }
  function close() {
    fail("");
    show(undefined);
    trigger.current?.focus();
  }
  useEffect(() => {
    if (view === "menu") {
      const dismiss = (e: Event) => {
        if (!root.current?.contains(e.target as Node))
          show((current) => (current === "menu" ? undefined : current));
      };
      document.addEventListener("pointerdown", dismiss);
      document.addEventListener("focusin", dismiss);
      return () => {
        document.removeEventListener("pointerdown", dismiss);
        document.removeEventListener("focusin", dismiss);
      };
    }
    if (
      view === "passkey" ||
      view === "host" ||
      view === "profile" ||
      view === "password"
    ) {
      const node = dialog.current!;
      node.showModal();
      return () => node.close();
    }
  }, [view]);
  const avatar = (
    <span
      className="profileAvatar"
      style={{ background: colors[profile.color] }}
      aria-hidden
    >
      {initial(name)}
    </span>
  );
  const menu = (
    <div
      ref={root}
      className="accountMenu"
      onKeyDown={(e) => {
        if (e.key === "Escape" && view === "menu") close();
      }}
    >
      <button
        className="accountTrigger"
        ref={trigger}
        aria-label={"Account · " + name}
        title={name + " · " + role}
        aria-expanded={view === "menu"}
        onClick={() => show(view === "menu" ? undefined : "menu")}
      >
        {avatar}
        <ChevronDown size={13} />
      </button>
      {view === "menu" && (
        <div className="accountPopup">
          <div className="accountIdentity">
            {avatar}
            <div>
              <strong>{name}</strong>
              <small>
                {role} · {project}
              </small>
            </div>
          </div>
          <button
            onClick={() => {
              edit(profile);
              fail("");
              show("profile");
            }}
          >
            <Contact />
            My profile
          </button>
          {!hosted &&
            request &&
            session &&
            (!team || session.role === "lead") && (
              <button disabled={!team && disabled} onClick={() => show("host")}>
                <Server /> Host workspace
              </button>
            )}
          {request && (!team || session.role === "lead") && (
            <button disabled={disabled} onClick={() => show("team")}>
              <Users />
              Team access
            </button>
          )}
          {team && (
            <>
              {request && !session.guest && (
                <button
                  disabled={disabled}
                  onClick={() => {
                    fail("");
                    show("password");
                  }}
                >
                  <KeyRound />
                  Change password
                </button>
              )}
              {session.guest && !session.passkey && (
                <small>
                  Signing out ends guest access. You will need a new invitation.
                </small>
              )}
              <button disabled={disabled} onClick={() => change?.()}>
                <LogOut />
                Sign out of project
              </button>
            </>
          )}
          {disabled && (
            <small>Finish your current changes before managing access.</small>
          )}
        </div>
      )}
    </div>
  );
  return (
    <>
      {slot ? createPortal(menu, slot) : menu}
      {view === "team" && session && request && change && (
        <TeamAccess
          sharing={hosted ? undefined : () => show("host")}
          request={request}
          session={session}
          disabled={disabled}
          change={change}
          close={close}
        />
      )}
      {(view === "passkey" ||
        view === "host" ||
        view === "profile" ||
        view === "password") && (
        <dialog
          ref={dialog}
          className="accountDialog"
          aria-labelledby={id}
          onCancel={(e) => {
            e.preventDefault();
            if (!busy) close();
          }}
        >
          <header>
            <h2 id={id}>
              {view === "passkey"
                ? "Save a passkey"
                : view === "host"
                  ? "Host workspace"
                  : view === "profile"
                    ? "My profile"
                    : "Change password"}
            </h2>
            <button
              className="icon"
              aria-label="Close"
              disabled={busy}
              onClick={close}
            >
              <X />
            </button>
          </header>
          {view === "passkey" ? (
            <div className="hostInstructions">
              <p>
                Use your device PIN or biometrics to return to this project
                until the host revokes access. Your password manager may sync
                this passkey across devices.
              </p>
              <small>
                Only save a passkey on a trusted device. If you skip this, you
                can still set it up in My profile before this session ends.
              </small>
              {error && <p role="alert">{error}</p>}
              <footer>
                <button disabled={busy} onClick={close}>
                  Not now
                </button>
                <button
                  className="primary"
                  disabled={busy}
                  onClick={() => void enroll()}
                >
                  Create passkey
                </button>
              </footer>
            </div>
          ) : view === "host" ? (
            request &&
            (session?.role === "lead" || session?.role === "personal") && (
              <HostPanel
                request={request}
                project={project}
                disabled={disabled}
              />
            )
          ) : (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (busy) return;
                fail("");
                try {
                  if (view === "profile") {
                    const next = { ...draft, name: draft.name.trim() };
                    if (session?.guest && request) {
                      setBusy(true);
                      await request("guest_profile", { name: next.name });
                    }
                    localStorage.setItem(key, JSON.stringify(next));
                    save(next);
                    close();
                  } else if (request && !disabled) {
                    const data = new FormData(e.currentTarget);
                    if (data.get("password") !== data.get("confirm"))
                      return fail("Passwords do not match.");
                    setBusy(true);
                    await request("change_password", {
                      currentPassword: data.get("currentPassword"),
                      password: data.get("password"),
                    });
                    change?.();
                  }
                } catch (e) {
                  fail(String(e));
                } finally {
                  setBusy(false);
                }
              }}
            >
              {view === "profile" ? (
                <>
                  <div className="accountIdentity">
                    <span
                      className="profileAvatar"
                      style={{ background: colors[draft.color] }}
                    >
                      {initial(
                        draft.name.trim() || session?.username || "Personal",
                      )}
                    </span>
                    <div>
                      <strong>
                        {draft.name.trim() || session?.username || "Personal"}
                      </strong>
                      <small>
                        {role}
                        {team && !session.guest
                          ? " · @" + session.username
                          : ""}{" "}
                        · {project}
                      </small>
                    </div>
                  </div>
                  <label>
                    Display name
                    <input
                      required={session?.guest}
                      maxLength={64}
                      placeholder={session?.username || "Personal"}
                      value={draft.name}
                      onChange={(e) => edit({ ...draft, name: e.target.value })}
                    />
                  </label>
                  <fieldset>
                    <legend>Avatar color</legend>
                    {(Object.keys(colors) as Profile["color"][]).map(
                      (color) => (
                        <button
                          key={color}
                          type="button"
                          title={color}
                          aria-label={color}
                          aria-pressed={color === draft.color}
                          style={{ background: colors[color] }}
                          onClick={() => edit({ ...draft, color })}
                        >
                          {draft.color === color && <Check />}
                        </button>
                      ),
                    )}
                  </fieldset>
                  {session?.guest &&
                    supportsPasskey &&
                    (session.passkey ? (
                      <small>Passkey active · Access until revoked</small>
                    ) : (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void enroll()}
                      >
                        Create passkey
                      </button>
                    ))}
                  <small>
                    {session?.guest
                      ? "Your display name is visible to the host. Avatar color stays on this device."
                      : "Your display name and avatar are saved on this device only."}
                  </small>
                </>
              ) : (
                <>
                  <label>
                    Current password
                    <input
                      type="password"
                      name="currentPassword"
                      required
                      autoComplete="current-password"
                    />
                  </label>
                  <label>
                    New password
                    <input
                      type="password"
                      name="password"
                      required
                      minLength={10}
                      placeholder="At least 10 characters"
                      autoComplete="new-password"
                    />
                  </label>
                  <label>
                    Confirm new password
                    <input
                      type="password"
                      name="confirm"
                      required
                      minLength={10}
                      autoComplete="new-password"
                    />
                  </label>
                  <small>
                    Changing your password signs you out of this project on all
                    devices.
                  </small>
                </>
              )}
              {error && <span role="alert">{error}</span>}
              <footer>
                <button type="button" disabled={busy} onClick={close}>
                  Cancel
                </button>
                <button
                  className="primary"
                  disabled={busy || (view === "password" && disabled)}
                >
                  {busy
                    ? "Saving…"
                    : view === "profile"
                      ? "Save changes"
                      : "Change password"}
                </button>
              </footer>
            </form>
          )}
        </dialog>
      )}
    </>
  );
}

type HostState = {
  running: boolean;
  starting: boolean;
  url?: string;
  error?: string;
  other?: boolean;
};

function HostPanel({
  request,
  project,
  disabled,
}: {
  request: NonNullable<Store["file"]>;
  project: string;
  disabled: boolean;
}) {
  const [state, setState] = useState<HostState | null>(null);
  const [error, fail] = useState("");
  const [busy, setBusy] = useState(false);
  const [copyMessage, report] = useState("");
  const inflight = useRef(0);
  useEffect(() => {
    let active = true;
    let timer: number;
    async function poll() {
      const ticket = inflight.current;
      try {
        const next = await request<HostState>("host_status");
        if (active && ticket === inflight.current) setState(next);
      } catch (e) {
        if (active && ticket === inflight.current) {
          fail(String(e));
          setState(null);
          return;
        }
      }
      if (active) timer = window.setTimeout(poll, 1500);
    }
    void poll();
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [request]);
  const on = state?.running || state?.starting;
  async function toggle() {
    inflight.current++;
    setBusy(true);
    report("");
    fail("");
    try {
      setState(await request<HostState>(on ? "host_stop" : "host_start"));
    } catch (e) {
      fail(String(e));
    } finally {
      inflight.current++;
      setBusy(false);
    }
  }
  return (
    <div className="hostInstructions">
      <strong>{project}</strong>
      <div role="status" className="hostStatus" data-live={!!state?.running}>
        {!state
          ? error
            ? "Unavailable"
            : "Checking server…"
          : state.other
            ? "Another project is hosting. Stop its server first."
            : state.starting
              ? "Connecting to Cloudflare…"
              : state.running
                ? "Server online"
                : "Server offline"}
      </div>
      <p>
        Start the server to share this project through Cloudflare Tunnel. Each
        guest needs a separate invitation.
      </p>
      {!state?.other && (
        <GuestInvites
          request={request}
          url={state?.running ? state.url : undefined}
        />
      )}
      {state?.running && state.url && !state.other && (
        <>
          <label>
            Returning members
            <input
              readOnly
              value={state.url}
              onFocus={(e) => e.target.select()}
            />
          </label>
          <button
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(state.url!);
                report("URL copied.");
              } catch {
                report("Select the URL and copy it manually.");
              }
            }}
          >
            Copy team URL
          </button>
          {copyMessage && <small role="status">{copyMessage}</small>}
        </>
      )}
      <small>
        Keep this computer awake. Closing this panel keeps the server running.
        Stop the server or quit Probem to end access.
      </small>
      {(error || state?.error) && <p role="alert">{error || state?.error}</p>}
      {state && !state.other && (
        <footer>
          <button
            className={on ? "" : "primary"}
            disabled={busy || (!on && disabled)}
            onClick={toggle}
          >
            {on ? "Stop Server" : "Start Server"}
          </button>
        </footer>
      )}
    </div>
  );
}

type Guests = {
  urlToken?: string;
  inviteId?: string;
  items: {
    id: string;
    role: string;
    name: string;
    pending: boolean;
    expires: number;
  }[];
};
function GuestInvites({
  request,
  url,
}: {
  request: NonNullable<Store["file"]>;
  url?: string;
}) {
  const [items, list] = useState<Guests["items"]>([]);
  const [role, choose] = useState("viewer");
  const [link, share] = useState("");
  const [inviteId, setInviteId] = useState<string>();
  useEffect(() => {
    if (
      link &&
      inviteId &&
      !items.some((item) => item.id === inviteId && item.pending)
    ) {
      share("");
      notify("Invitation no longer pending.");
    }
  }, [link, inviteId, items]);
  const [message, notify] = useState("");
  const [error, fail] = useState("");
  const [busy, wait] = useState(false);
  const [confirm, setConfirm] = useState("");
  const sequence = useRef(0);
  useEffect(() => {
    let active = true;
    let timer: number;
    async function refresh() {
      const n = sequence.current;
      try {
        const data = await request<Guests>("invite_list");
        if (active && data && n === sequence.current) list(data.items);
      } catch (e) {
        if (active) fail(String(e));
      }
      if (active) timer = window.setTimeout(refresh, 5000);
    }
    void refresh();
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [request]);
  async function send(id?: string) {
    sequence.current++;
    wait(true);
    fail("");
    notify("");
    setConfirm("");
    try {
      const result = await request<Guests>(
        id ? "invite_revoke" : "invite_create",
        id ? { id } : { role },
      );
      if (!result) return;
      list(result.items);
      setInviteId(result.inviteId);
      share(
        result.urlToken && url
          ? url + "#invite=" + encodeURIComponent(result.urlToken)
          : "",
      );
      if (id) notify("Access revoked.");
    } catch (e) {
      fail(String(e));
    } finally {
      sequence.current++;
      wait(false);
    }
  }
  return (
    <section className="guestInvites">
      {url && (
        <>
          <label>
            Invite role
            <select
              value={role}
              disabled={busy}
              onChange={(e) => choose(e.target.value)}
            >
              {["viewer", "developer", "tester"].map((r) => (
                <option key={r} value={r}>
                  {labels[r]}
                </option>
              ))}
            </select>
          </label>
          <small>
            One use within 24 hours. Anyone with this link can join. Send it
            privately.
          </small>
          <button
            className="primary"
            disabled={busy}
            onClick={() => void send()}
          >
            Create invite link
          </button>
          {link && (
            <>
              <input
                readOnly
                aria-label="One-time invite link"
                value={link}
                onFocus={(e) => e.target.select()}
              />
              <button
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(link);
                    notify("Invitation copied.");
                  } catch {
                    notify("Select the link and copy it manually.");
                  }
                }}
              >
                Copy invite link
              </button>
            </>
          )}
        </>
      )}
      {message && <small role="status">{message}</small>}
      {error && <p role="alert">{error}</p>}
      {!!items.length && (
        <strong>Guests and invitations · {items.length}</strong>
      )}
      {items.map((item) => (
        <div className="guestRow" key={item.id}>
          <div>
            <b>{item.pending ? "Pending invitation" : item.name || "Guest"}</b>
            <small>
              {labels[item.role]} · {item.id.slice(0, 6)}
            </small>
            <small>
              {item.expires === 0
                ? "Until revoked"
                : "Expires " + new Date(item.expires * 1000).toLocaleString()}
            </small>
          </div>
          <button
            disabled={busy}
            onClick={() =>
              confirm === item.id ? void send(item.id) : setConfirm(item.id)
            }
          >
            {confirm === item.id ? "Confirm revoke" : "Revoke"}
          </button>
        </div>
      ))}
    </section>
  );
}
