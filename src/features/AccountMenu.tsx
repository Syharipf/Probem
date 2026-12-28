import { registerPasskey, supportsPasskey } from "./passkey";
import { hosted } from "../hosted";
import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  ChevronDown,
  Contact,
  KeyRound,
  LogOut,
  Users,
  X,
  Check,
  Link2,
  ShieldCheck,
  BriefcaseBusiness,
  CircleUserRound,
  ClipboardCheck,
  CodeXml,
  Eye,
} from "lucide-react";
import type { DesktopProviders, Session } from "../workspace";
import type { Store } from "./requirements/model";
import { TeamAccess, labels } from "./TeamAccess";
import { HostControl } from "./HostControls";
import "./account.css";

const colors = {
  Gold: "#e7bf7c",
  Mint: "#80cfb8",
  Blue: "#96bdf5",
  Lavender: "#c1aff4",
  Rose: "#eca4ae",
};
type Profile = { name: string; color: keyof typeof colors };
const roleIcons: Record<string, typeof ShieldCheck> = {
  owner: ShieldCheck,
  lead: ShieldCheck,
  developer: CodeXml,
  tester: ClipboardCheck,
  pm: BriefcaseBusiness,
  viewer: Eye,
  personal: CircleUserRound,
};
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
  otherDrafts,
}: {
  project: string;
  projectId?: string;
  slot?: HTMLElement;
  session?: Session;
  request?: Store["file"];
  change?: (next?: Session, signedOut?: boolean) => void;
  otherDrafts?: () => boolean;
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
  useEffect(() => {
    const next = {
      ...loadProfile(key),
      ...(session?.guest ? { name: session.name || "" } : {}),
    };
    save(next);
    edit(next);
  }, [key, session?.guest, session?.name]);
  const [view, show] = useState<
    "menu" | "team" | "profile" | "password" | "passkey" | "providers" | undefined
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
  async function sessionAction(nextRole?: string) {
    if (!session?.token || !request || !change || disabled || busy) return;
    fail("");
    if (otherDrafts?.()) {
      fail("Save or discard changes in your other project tabs first.");
      return;
    }
    setBusy(true);
    try {
      if (nextRole) {
        const next = await request<Session>("switch_role", { role: nextRole });
        if (!next) throw new Error("Could not switch roles.");
        close();
        change({ ...session, ...next });
      } else {
        await request(session.guest && !session.passkey ? "guest_logout" : "logout");
        close();
        change(undefined, true);
      }
    } catch (error) {
      fail(String(error));
    } finally {
      setBusy(false);
    }
  }

  const rolePicker = session && (session.roles?.length ?? 0) > 1 && request && change && (
    <div className="accountRolePicker">
      <label htmlFor={id + "-role"}>Active role</label>
      <small id={id + "-role-help"} className="accountRoleHint">
        Switching also updates your MCP token’s role for this project on {hosted ? "web" : "desktop"}. The token stays the same.
      </small>
      <div className="accountRoleControl">
        <span className="accountRoleIcon" aria-hidden="true">
          {(() => {
            const Icon = roleIcons[session.role] ?? ShieldCheck;
            return <Icon />;
          })()}
        </span>
        <select
          id={id + "-role"}
          aria-describedby={id + "-role-help"}
          value={session.role}
          disabled={disabled || busy}
          onChange={(event) => void sessionAction(event.currentTarget.value)}
        >
          <option value="owner">{labels.owner}</option>
          {session.roles?.map((value) => <option key={value} value={value}>{labels[value] ?? value}</option>)}
        </select>
        <ChevronDown className="accountRoleChevron" aria-hidden="true" />
      </div>
    </div>
  );
  const logoutButton = team && request && change && (
    <button type="button" className="accountLogout" disabled={disabled || busy} onClick={() => void sessionAction()}>
      <LogOut aria-hidden="true" />
      Sign out
    </button>
  );
  const canHost =
    !hosted &&
    request &&
    session &&
    ["personal", "lead", "owner"].includes(session.role);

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
      view === "profile" ||
      view === "password" || view === "providers"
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
        if (e.key !== "Escape" || view !== "menu") return;
        const select =
          e.target instanceof Element ? e.target.closest("select") : null;
        if (select) {
          try {
            if (select.matches(":open")) return;
          } catch {
            /* :open unsupported; fall back to normal menu dismissal. */
          }
        }
        close();
      }}
    >
      <button
        className="accountTrigger"
        ref={trigger}
        aria-label={"Account · " + name}
        title={name + " · " + role}
        aria-expanded={view === "menu"}
        onClick={() => { fail(""); show(view === "menu" ? undefined : "menu"); }}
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
          {rolePicker}
          {error && <small role="alert">{error}</small>}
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
          {request && (!team || ["lead", "owner"].includes(session.role)) && (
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
              {!hosted && request && !session.guest && (
                <button disabled={disabled} onClick={() => show("providers")}>
                  <Link2 aria-hidden="true" /> Connected accounts
                </button>
              )}
              {session.guest && !session.passkey && (
                <small>
                  Signing out ends guest access. You will need a new invitation.
                </small>
              )}
              {logoutButton}
            </>
          )}
          {disabled && (
            <small>Finish your current changes before managing access.</small>
          )}
        </div>
      )}
    </div>
  );
  const headerControls = (
    <>
      {canHost && request && <HostControl request={request} disabled={disabled} />}
      {menu}
    </>
  );
  return (
    <>
      {slot ? createPortal(headerControls, slot) : headerControls}
      {view === "team" && session && request && change && (
        <TeamAccess
          allowInvites={!hosted}
          request={request}
          session={session}
          disabled={disabled}
          change={change}
          close={close}
        />
      )}
      {(view === "passkey" ||
        view === "profile" ||
        view === "password" || view === "providers") && (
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
                : view === "profile"
                    ? "My profile"
                    : view === "providers" ? "Connected accounts" : "Change password"}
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
          ) : view === "providers" && request ? (
            <ConnectedAccounts request={request} busy={busy} setBusy={setBusy} />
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
                  {rolePicker}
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
                {view === "profile" && logoutButton}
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

function ConnectedAccounts({
  request, busy, setBusy,
}: {
  request: NonNullable<Store["file"]>;
  busy: boolean;
  setBusy: (value: boolean) => void;
}) {
  const [enabled, enable] = useState<DesktopProviders>();
  const [providers, setProviders] = useState<string[]>();
  const [error, fail] = useState("");
  useEffect(() => {
    let active = true;
    Promise.all([
      request<DesktopProviders>("identity_status"),
      request<{ providers: string[] }>("identity_links"),
    ]).then(([status, links]) => {
      if (active) {
        enable(status ?? undefined);
        setProviders(links?.providers ?? []);
      }
    }).catch((error) => { if (active) fail(String(error)); });
    return () => { active = false; };
  }, [request]);
  async function link(provider: "google" | "github") {
    setBusy(true);
    fail("");
    try {
      const result = await request<{ providers: string[] }>("identity_link", { provider });
      setProviders(result?.providers ?? []);
    } catch (error) {
      fail(String(error));
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="hostInstructions">
      <p>Use a connected account to sign into this same Probem account.</p>
      {error && <p role="alert">{error}</p>}
      {busy && <p role="status">Complete the connection in your browser…</p>}
      {providers && !enabled?.google && !enabled?.github && <p>Google and GitHub setup is required for this installation.</p>}
      {([["google", "Google"], ["github", "GitHub"]] as const).map(([provider, label]) => (
        <button type="button" key={provider} disabled={busy || !enabled?.[provider] || providers?.includes(provider)}
          onClick={() => void link(provider)}>
          {providers?.includes(provider) ? label + " connected" : "Connect " + label}
        </button>
      ))}
    </div>
  );
}
