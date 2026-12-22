import { deviceKey, loginWithPasskey } from "../passkey";
import { hosted, projectSlug } from "../../hosted";
import { isTauri } from "@tauri-apps/api/core";
import { useCallback, useEffect, useMemo, useState } from "react";
import type { LocalProject } from "../../projects";
import { call, type Session, type Payload } from "../../workspace";
import { Login } from "../Login";
import { Register } from "./Register";
import { desktopStore, temporaryStore } from "./store";
import "./details.css";

// Keep a preview folder's saved session data available when its bookmark is reopened.
const previews = new WeakMap<
  FileSystemDirectoryHandle,
  ReturnType<typeof temporaryStore>
>();
function previewFor(handle?: FileSystemDirectoryHandle) {
  if (!handle) return temporaryStore();
  const store = previews.get(handle) ?? temporaryStore();
  previews.set(handle, store);
  return store;
}

type Props = {
  accountSlot: HTMLDivElement | null;
  report?: string;
  setReport: (stage?: string) => void;
  go: (page: string) => void;
  view?: string;
  showDetails: () => void;
  project?: LocalProject;
  active: boolean;
  guarded: Set<string>;
};
export function RequirementPage({
  project,
  active,
  guarded,
  accountSlot,
  go,
  report,
  setReport,
  view,
  showDetails,
}: Props) {
  const [visited, setVisited] = useState(active);
  useEffect(() => {
    if (active) setVisited(true);
  }, [active]);
  const id = project?.id ?? "workspace";
  const guard = useCallback(
    (dirty: boolean) => {
      if (dirty) guarded.add(id);
      else guarded.delete(id);
    },
    [guarded, id],
  );
  if (!visited && !active) return null;
  return (
    <div className="reqPage" hidden={!active}>
      <Details
        accountSlot={accountSlot}
        go={go}
        report={report}
        setReport={setReport}
        view={view}
        showDetails={showDetails}
        project={project}
        guard={guard}
      />
    </div>
  );
}

function Details({
  accountSlot,
  go,
  report,
  setReport,
  view,
  showDetails,
  project,
  guard,
}: Omit<Props, "active" | "guarded"> & {
  guard: (dirty: boolean) => void;
}) {
  const id = hosted || isTauri() ? project?.id : undefined;
  const [configured, configure] = useState<boolean>();
  const [auth, authorize] = useState<Session>();
  const [busy, setBusy] = useState("");
  const [error, fail] = useState("");
  const [pendingInvite, setInvite] = useState("");
  function readInvite() {
    const invite = new URLSearchParams(location.hash.slice(1)).get("invite");
    if (!invite) return false;
    history.replaceState(null, "", location.pathname + location.search);
    fail("");
    setInvite(invite);
    return true;
  }
  useEffect(() => {
    if (!id) return;
    if (hosted) {
      configure(true);
      if (!readInvite()) {
        try {
          const device = localStorage.getItem(deviceKey());
          if (device) void access({ device });
        } catch {
          /* Private browsing can still use a one-time invite. */
        }
      }
      return;
    }
    let live = true;
    call<boolean>(id, "", "configured")
      .then((value) => {
        if (live) {
          configure(value);
          if (!value) authorize({ role: "personal", token: "" });
        }
      })
      .catch((e) => {
        if (live) fail(String(e));
      });
    return () => {
      live = false;
    };
  }, [id]);
  useEffect(() => {
    if (!hosted || auth) return;
    window.addEventListener("hashchange", readInvite);
    return () => window.removeEventListener("hashchange", readInvite);
  }, [auth]);
  useEffect(() => {
    if (id && auth?.token && !auth.guest)
      return () => {
        void call(id, auth.token, "logout").catch(() => {});
      };
  }, [id, auth]);
  useEffect(() => {
    if (!auth || !hosted) return;
    function ended() {
      authorize(undefined);
      fail("Session ended. Reopen the workspace or ask the host for access.");
    }
    window.addEventListener("probem-session-ended", ended);
    return () => window.removeEventListener("probem-session-ended", ended);
  }, [auth]);
  const store = useMemo(
    () => (id ? auth && desktopStore(id, auth) : previewFor(project?.handle)),
    [id, auth, project?.handle],
  );
  async function access(data: Payload) {
    if (!id || busy) return;
    setBusy("login");
    fail("");
    try {
      const op =
        hosted && data.invite
          ? "join"
          : hosted && data.device
            ? "resume"
            : "login";
      const result: Session & { device?: string } =
        hosted && data.passkey
          ? await loginWithPasskey()
          : await call<Session>(id, "", op, data);
      const session: Session = {
        token: result.token,
        role: result.role,
        username: result.username,
        name: result.name,
        guest: result.guest,
        passkey: result.passkey,
      };
      if (op === "join") {
        try {
          if (result.device) localStorage.setItem(deviceKey(), result.device);
          else localStorage.removeItem(deviceKey());
        } catch {
          /* Storage is optional for the current session. */
        }
      }
      setInvite("");
      authorize(session);
      configure(true);
    } catch (e) {
      if (data.device && String(e).includes("expired, used or revoked")) {
        try {
          if (localStorage.getItem(deviceKey()) === data.device)
            localStorage.removeItem(deviceKey());
        } catch {
          /* Storage may be unavailable. */
        }
        fail("Temporary access ended. Use a passkey or ask for a new invite.");
      } else fail(String(e));
    } finally {
      setBusy("");
    }
  }
  if (!store && project)
    return (
      <div className="reqLogin">
        {error && <div role="alert">{error}</div>}
        {configured && (
          <Login
            project={project}
            busy={busy}
            act={access}
            invite={pendingInvite}
          />
        )}
      </div>
    );
  return (
    store && (
      <Register
        key={auth?.role}
        session={auth}
        changeSession={(session) => {
          if (!session && auth?.guest && id) {
            try {
              localStorage.removeItem(deviceKey());
            } catch {
              /* Local storage unavailable. */
            }
            void call(
              id,
              auth.token,
              auth.passkey ? "logout" : "guest_logout",
            ).catch(() => {
              fail(
                "Device sign-out could not be confirmed. Ask the host to revoke access.",
              );
            });
          }
          configure(true);
          authorize(session);
          fail("");
        }}
        go={go}
        report={report}
        setReport={setReport}
        view={view}
        showDetails={showDetails}
        store={store}
        project={
          hosted ? projectSlug || "main" : (project?.name ?? "Workspace")
        }
        guard={guard}
        accountSlot={accountSlot}
        projectId={hosted ? projectSlug || "main" : id}
      />
    )
  );
}
