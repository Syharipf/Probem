import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  ChevronDown,
  Cloud,
  LogIn,
  Contact,
  KeyRound,
  LogOut,
  Users,
  X,
  Check,
} from "lucide-react";
import { pendingInvite } from "./InviteLinks";
import { CloudProjects } from "./CloudProjects";
import { cloudStatus, type CloudStatus } from "./cloudTransport";
import type { Session, Workspace } from "../workspace";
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
  workspace,
  slot,
  session,
  request,
  change,
  disabled = false,
}: {
  project: string;
  projectId?: string;
  workspace?: Workspace;
  slot?: HTMLElement;
  session?: Session;
  request?: Store["file"];
  change?: (next?: Session) => void;
  disabled?: boolean;
}) {
  const [cloud, setCloud] = useState<CloudStatus>({
    configured: false,
    user: null,
  });
  const team = !!session?.token;
  const role = team ? labels[session.role] : "Personal";
  const key = team
    ? JSON.stringify(["probem.profile", projectId, session.username])
    : "probem.profile.personal";
  const [profile, save] = useState(() => loadProfile(key));
  const [draft, edit] = useState(profile);
  const [view, show] = useState<
    "menu" | "team" | "profile" | "password" | "cloud"
  >();
  const [busy, setBusy] = useState(false);
  const [error, fail] = useState("");
  const openOnLoad = useRef(
    !!pendingInvite() ||
      import.meta.env.MODE === "pages" ||
      new URLSearchParams(location.search).has("shared"),
  );
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const id = useId();
  const name =
    profile.name || session?.username || cloud.user?.name || "Personal";
  useEffect(() => {
    let active = true;
    if (!view || view === "menu")
      void cloudStatus()
        .then((data) => {
          if (active) {
            setCloud(data);
            if (!slot && openOnLoad.current) {
              openOnLoad.current = false;
              history.replaceState(null, "", location.pathname);
              show("cloud");
            }
          }
        })
        .catch(() => {});
    return () => {
      active = false;
    };
  }, [view]);
  const initial = (value: string) =>
    value
      .trim()
      .split(/[\s._-]+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((s) => Array.from(s)[0])
      .join("")
      .toUpperCase() || "?";
  function close() {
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
    if (view === "profile" || view === "password") {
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
              {cloud.user && <small>{cloud.user.email}</small>}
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
          <button onClick={() => show("cloud")}>
            {cloud.user ? (
              <>
                <Cloud />
                Shared with me
              </>
            ) : (
              <>
                <LogIn />
                Sign in
              </>
            )}
          </button>
          {request && (!team || session.role === "lead") && (
            <button disabled={disabled} onClick={() => show("team")}>
              <Users />
              Team access
            </button>
          )}
          {team && (
            <>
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
      {view === "cloud" && (
        <CloudProjects
          status={cloud}
          update={setCloud}
          close={close}
          source={
            !disabled &&
            workspace &&
            projectId &&
            (!team || session.role === "lead")
              ? { id: projectId, name: project, workspace }
              : undefined
          }
        />
      )}
      {view === "team" && session && request && change && (
        <TeamAccess
          sharing={() => show("cloud")}
          request={request}
          session={session}
          disabled={disabled}
          change={change}
          close={close}
        />
      )}
      {(view === "profile" || view === "password") && (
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
              {view === "profile" ? "My profile" : "Change password"}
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
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (busy) return;
              fail("");
              try {
                if (view === "profile") {
                  const next = { ...draft, name: draft.name.trim() };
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
                      {team ? " · @" + session.username : ""} · {project}
                    </small>
                  </div>
                </div>
                <label>
                  Display name
                  <input
                    maxLength={64}
                    placeholder={session?.username || "Personal"}
                    value={draft.name}
                    onChange={(e) => edit({ ...draft, name: e.target.value })}
                  />
                </label>
                <fieldset>
                  <legend>Avatar color</legend>
                  {(Object.keys(colors) as Profile["color"][]).map((color) => (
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
                  ))}
                </fieldset>
                <small>
                  Your display name and avatar are saved on this device only.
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
        </dialog>
      )}
    </>
  );
}
