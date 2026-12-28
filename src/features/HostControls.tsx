import { useEffect, useRef, useState } from "react";
import { Server } from "lucide-react";
import type { Store } from "./requirements/model";
import "./account.css";

const roleLabels: Record<string, string> = {
  viewer: "Viewer",
  developer: "Developer",
  tester: "Tester",
  pm: "Product Manager",
};

type HostState = {
  running: boolean;
  starting: boolean;
  url?: string;
  error?: string;
  other?: boolean;
};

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

type Request = NonNullable<Store["file"]>;

export function HostControl({
  request,
  disabled,
}: {
  request: Request;
  disabled: boolean;
}) {
  const [state, setState] = useState<HostState | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, fail] = useState("");
  const inflight = useRef(0);

  useEffect(() => {
    let active = true;
    let timer: number;
    async function poll() {
      const ticket = inflight.current;
      try {
        const next = await request<HostState>("host_status");
        if (active && ticket === inflight.current) {
          setState(next);
          fail("");
        }
      } catch (e) {
        if (active && ticket === inflight.current) fail(String(e));
      }
      if (active) timer = window.setTimeout(poll, 1500);
    }
    void poll();
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [request]);

  const status = state?.other
    ? "Offline"
    : state?.starting
      ? "Starting"
      : state?.running
        ? "Online"
        : "Offline";
  const cannotStart = !!state?.other;

  async function toggle() {
    if (busy || disabled || cannotStart) return;
    const stop = !!state?.running;
    inflight.current++;
    setBusy(true);
    fail("");
    if (!stop) setState({ running: false, starting: true });
    try {
      setState(await request<HostState>(stop ? "host_stop" : "host_start"));
    } catch (e) {
      fail(String(e));
    } finally {
      inflight.current++;
      setBusy(false);
    }
  }

  return (
    <div className="hostControl">
      <span className="hostControlStatus" data-state={status.toLowerCase()} role="status" aria-live="polite">
        <span aria-hidden="true" />
        {status}
      </span>
      <button
        type="button"
        className="hostControlButton"
        disabled={disabled || busy || (!state && !error) || !!state?.starting || cannotStart}
        title={cannotStart ? "Another project is hosting. Stop it first." : undefined}
        onClick={() => void toggle()}
      >
        <Server aria-hidden="true" />
        {state?.running ? "Stop Host" : "Start Host"}
      </button>
      {(error || state?.error) && <span className="hostControlError" role="alert">{error || state?.error}</span>}
    </div>
  );
}

export function HostInvites({ request }: { request: Request }) {
  const [state, setState] = useState<HostState | null>(null);
  const [error, fail] = useState("");
  useEffect(() => {
    let active = true;
    let timer: number;
    async function poll() {
      try {
        const next = await request<HostState>("host_status");
        if (active) {
          setState(next);
          fail("");
        }
      } catch (e) {
        if (active) fail(String(e));
      }
      if (active) timer = window.setTimeout(poll, 3000);
    }
    void poll();
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [request]);
  const url = state?.running && !state.other ? state.url : undefined;
  return (
    <div className="hostInviteSettings">
      {!url && <p>Start Host from the workspace header to create invitation links.</p>}
      {error && <p role="alert">{error}</p>}
      <GuestInvites request={request} url={url} />
    </div>
  );
}

function GuestInvites({ request, url }: { request: Request; url?: string }) {
  const [items, list] = useState<Guests["items"]>([]);
  const [role, choose] = useState("viewer");
  const [link, share] = useState("");
  const [inviteId, setInviteId] = useState<string>();
  const [message, notify] = useState("");
  const [error, fail] = useState("");
  const [busy, wait] = useState(false);
  const [confirm, setConfirm] = useState("");
  const sequence = useRef(0);

  useEffect(() => {
    if (link && inviteId && !items.some((item) => item.id === inviteId && item.pending)) {
      share("");
      notify("Invitation is no longer pending.");
    }
  }, [link, inviteId, items]);

  useEffect(() => {
    let active = true;
    let timer: number;
    async function refresh() {
      const current = sequence.current;
      try {
        const data = await request<Guests>("invite_list");
        if (active && data && current === sequence.current) list(data.items);
      } catch (e) {
        if (active) fail(String(e));
      }
      if (active) timer = window.setTimeout(refresh, 5000);
    }
    void refresh();
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [request]);

  async function send(id?: string) {
    sequence.current++;
    wait(true);
    fail("");
    notify("");
    setConfirm("");
    try {
      const result = await request<Guests>(id ? "invite_revoke" : "invite_create", id ? { id } : { role });
      if (!result) return;
      list(result.items);
      setInviteId(result.inviteId);
      share(result.urlToken && url ? url + "#invite=" + encodeURIComponent(result.urlToken) : "");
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
            <select value={role} disabled={busy} onChange={(event) => choose(event.target.value)}>
              {["viewer", "developer", "tester", "pm"].map((value) => (
                <option key={value} value={value}>{roleLabels[value]}</option>
              ))}
            </select>
          </label>
          <small>One use within 24 hours. Anyone with this link can join. Send it privately.</small>
          <button className="primary" disabled={busy} onClick={() => void send()}>Create invite link</button>
          {link && (
            <>
              <input readOnly aria-label="One-time invite link" value={link} onFocus={(event) => event.target.select()} />
              <button onClick={async () => {
                try {
                  await navigator.clipboard.writeText(link);
                  notify("Invitation copied.");
                } catch {
                  notify("Select the link and copy it manually.");
                }
              }}>Copy invite link</button>
            </>
          )}
        </>
      )}
      {message && <small role="status">{message}</small>}
      {error && <p role="alert">{error}</p>}
      {!!items.length && <strong>Guests and invitations · {items.length}</strong>}
      {items.map((item) => (
        <div className="guestRow" key={item.id}>
          <div>
            <b>{item.pending ? "Pending invitation" : item.name || "Guest"}</b>
            <small>{roleLabels[item.role] ?? item.role} · {item.id.slice(0, 6)}</small>
            <small>{item.expires === 0 ? "Until revoked" : "Expires " + new Date(item.expires * 1000).toLocaleString()}</small>
          </div>
          <button disabled={busy} onClick={() => confirm === item.id ? void send(item.id) : setConfirm(item.id)}>
            {confirm === item.id ? "Confirm revoke" : "Revoke"}
          </button>
        </div>
      ))}
    </section>
  );
}
