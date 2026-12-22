import { isTauri } from "@tauri-apps/api/core";
import { useEffect, useState } from "react";
import { rpc } from "./cloudTransport";

export const roles = {
  owner: "Owner",
  lead: "QA Lead",
  developer: "Developer",
  tester: "Tester",
  viewer: "Viewer (PM / PO)",
};
type Role = Exclude<keyof typeof roles, "owner">;
const key = "probem.pendingInvite";
const publicOrigin =
  import.meta.env.VITE_PUBLIC_WEB_URL || "https://probem.syharipf.my.id";
const legacyHost = location.hostname === "probem.pages.dev";
const fragment = /^#invite=([a-f0-9]{64})$/.exec(location.hash);
if (
  fragment &&
  legacyHost &&
  new URL(publicOrigin).origin !== location.origin
) {
  location.replace(new URL("/?shared" + fragment[0], publicOrigin).href);
} else if (fragment) {
  sessionStorage.setItem(key, fragment[1]);
  history.replaceState(null, "", location.pathname + location.search);
}
export const pendingInvite = () => sessionStorage.getItem(key);

type Link = { id: string; role: Role; expires: string };
type Result = { links: Link[]; id?: string; token?: string };
export function InviteLinks({ project }: { project: string }) {
  const [list, setList] = useState<Result>();
  const [role, select] = useState<Role>("viewer");
  const [busy, wait] = useState(false);
  const [error, fail] = useState("");
  const [message, notify] = useState("");
  const base = isTauri() || legacyHost ? publicOrigin : location.origin;
  const created = list?.links.find((l) => l.id === list.id);
  const url =
    created && list?.token
      ? base.replace(/\/$/, "") + "/?shared#invite=" + list.token
      : "";
  async function manage(action: string, id?: string) {
    wait(true);
    fail("");
    notify("");
    try {
      const next = await rpc<Result>("manage_links", {
        p_id: project,
        p_action: action,
        p_role: action === "create" ? role : null,
        p_link: id ?? null,
      });
      setList((last) =>
        last?.id && next.links.some((l) => l.id === last.id) && !next.token
          ? { ...next, id: last.id, token: last.token }
          : next,
      );
    } catch (e) {
      fail(String(e));
    } finally {
      wait(false);
    }
  }
  useEffect(() => {
    void manage("list");
  }, [project]);
  return (
    <article className="inviteLinks">
      <p>
        Anyone with this link and a verified account can join once. It expires
        in 24 hours. Share it privately.
      </p>
      <div className="cloudRow">
        <select
          disabled={busy}
          aria-label="Invitation role"
          value={role}
          onChange={(e) => select(e.target.value as Role)}
        >
          {(["viewer", "developer", "tester", "lead"] as const).map((r) => (
            <option key={r} value={r}>
              {roles[r]}
            </option>
          ))}
        </select>
        <button
          disabled={busy}
          className="primary"
          onClick={() => manage("create")}
        >
          Create link
        </button>
      </div>
      {url && created && (
        <>
          <small>
            Copy this link before leaving. Role: {roles[created.role]}
          </small>
          <div className="cloudRow">
            <input
              aria-label="Invitation URL"
              readOnly
              value={url}
              onFocus={(e) => e.target.select()}
            />
            <button
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(url);
                  notify("Link copied.");
                } catch {
                  notify("Select the URL and copy it manually.");
                }
              }}
            >
              Copy link
            </button>
          </div>
        </>
      )}
      {message && <small role="status">{message}</small>}
      {error && <p role="alert">{error}</p>}
      <div className="cloudRow">
        <div>Active links · {list?.links.length ?? 0}</div>
        <button disabled={busy} onClick={() => manage("list")}>
          Refresh links
        </button>
      </div>
      {list?.links.map((l) => (
        <div key={l.id} className="cloudRow">
          <div>
            {roles[l.role]} · {l.id.slice(0, 8)}
            <small>Expires {new Date(l.expires).toLocaleString()}</small>
          </div>
          <button disabled={busy} onClick={() => manage("revoke", l.id)}>
            Revoke link
          </button>
        </div>
      ))}
    </article>
  );
}

export function JoinLink({
  joined,
}: {
  joined: (id: string) => Promise<void>;
}) {
  const [token, setToken] = useState(pendingInvite);
  const [invite, setInvite] = useState<Link & { name: string }>();
  const [error, fail] = useState("");
  const [busy, wait] = useState(false);
  useEffect(() => {
    if (!token) return;
    let active = true;
    void rpc<Link & { name: string }>("join_link", {
      p_token: token,
      p_accept: false,
    })
      .then((v) => {
        if (active) setInvite(v);
      })
      .catch((e) => {
        if (active) fail(String(e));
      });
    return () => {
      active = false;
    };
  }, [token]);
  if (!token) return null;
  function dismiss() {
    sessionStorage.removeItem(key);
    setToken(null);
  }
  return (
    <article>
      <h3>Project invitation</h3>
      {invite ? (
        <p>
          Join <strong>{invite.name}</strong> as{" "}
          <strong>{roles[invite.role]}</strong>? This shares your verified email
          with the project owner.
        </p>
      ) : (
        !error && <p>Checking invitation…</p>
      )}
      {error && <p role="alert">{error}</p>}
      <div className="cloudRow">
        <button disabled={busy} onClick={dismiss}>
          Dismiss
        </button>
        {invite && (
          <button
            disabled={busy}
            className="primary"
            onClick={async () => {
              wait(true);
              try {
                const result = await rpc<Link>("join_link", {
                  p_token: token,
                  p_accept: true,
                });
                dismiss();
                await joined(result.id);
              } catch (e) {
                fail(String(e));
              } finally {
                wait(false);
              }
            }}
          >
            Join project
          </button>
        )}
      </div>
    </article>
  );
}
