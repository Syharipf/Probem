import { deviceKey, loginWithPasskey } from "../passkey";
import { clearSession, desktopSession, savedSession, saveSession } from "../tabSession";
import { hosted, projectSlug, sessionHost } from "../../hosted";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { useCallback, useEffect, useMemo, useState } from "react";
import { missingWorkspace, type LocalProject } from "../../projects";
import { call, type DesktopProviders, type EventRow, type Session, type Payload } from "../../workspace";
import { Login } from "../Login";
import { showToast } from "../../toasts";
import { Register } from "./Register";
import { Guidebook, type GuidebookEntry } from "../Guidebook";
import { menuGuidebook } from "../menuGuidebook";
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
  backToProjects?: () => void;
  project?: LocalProject;
  active: boolean;
  guideEntry?: GuidebookEntry;
  guarded: Set<string>;
  onActivity: (projectId: string, projectName: string, events: EventRow[]) => void;
};
export function RequirementPage({
  project,
  active,
  guideEntry,
  guarded,
  accountSlot,
  go,
  report,
  setReport,
  view,
  showDetails,
  backToProjects,
  onActivity,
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
      {guideEntry && (
        <div className="guidebookPageAction">
          <Guidebook entries={menuGuidebook} currentKey={guideEntry.id} />
        </div>
      )}
      <Details
        accountSlot={accountSlot}
        go={go}
        report={report}
        setReport={setReport}
        view={view}
        showDetails={showDetails}
        backToProjects={backToProjects}
        project={project}
        guard={guard}
        otherDrafts={() => [...guarded].some((key) => key !== id)}
        onActivity={onActivity}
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
  backToProjects,
  project,
  guard,
  otherDrafts,
  onActivity,
}: Omit<Props, "active" | "guarded"> & {
  guard: (dirty: boolean) => void;
  otherDrafts: () => boolean;
}) {
  const id = hosted || isTauri() ? project?.id : undefined;
  const [retry, reload] = useState(0);
  const [confirmNew, confirmCreation] = useState(false);
  const [recoveryError, reportRecovery] = useState("");
  async function recover(op: "restore_backup" | "fresh_workspace") {
    if (busy || !id || (op === "fresh_workspace" && !confirmNew)) return;
    setBusy(op);
    reportRecovery("");
    try {
      if (await invoke<boolean | null>("projects", {
        op, id, name: op === "fresh_workspace" ? "CREATE" : "",
        session: desktopSession()?.token,
      })) {
        confirmCreation(false);
        fail("");
        reload((version) => version + 1);
      }
    } catch (e) {
      reportRecovery(String(e));
    } finally {
      setBusy("");
    }
  }
  const [configured, configure] = useState<boolean>();
  const [auth, authorize] = useState<Session>();
  const [busy, setBusy] = useState("");
  const [error, fail] = useState("");
  const [notice, showNotice] = useState("");
  const [providers, enableProviders] = useState<DesktopProviders>();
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
      let active = true;
      async function restore() {
        const saved = savedSession();
        if (saved) {
          try {
            const server = await sessionHost();
            if (!active) return;
            if (server === saved.server) {
              const session = await call<Session>(id!, saved.session.token, "session_resume");
              if (active) authorize({ ...saved.session, ...session });
              return;
            }
            clearSession();
          } catch (e) {
            if (!active) return;
            if (savedSession()) {
              fail(String(e));
              return;
            }
          }
        }
        try {
          const device = localStorage.getItem(deviceKey());
          if (device) await access({ device });
        } catch {
          /* Private browsing can still use a one-time invite. */
        }
      }
      if (readInvite()) configure(true);
      else
        void restore().finally(() => {
          if (active) configure(true);
        });
      return () => {
        active = false;
      };
    }
    let live = true;
    void call<DesktopProviders>(id, "", "identity_status")
      .then((status) => { if (live) enableProviders(status); })
      .catch(() => { if (live) enableProviders(undefined); });
    call<boolean>(id, "", "configured")
      .then(async (value) => {
        if (!live) return;
        const session = desktopSession();
        if (session) {
          try {
            const current = await call<Session>(id, session.token, "session_resume");
            if (live) authorize(current);
          } catch (error) {
            if (live) {
              authorize(undefined);
              fail(String(error));
            }
          }
        } else if (value) {
          try {
            const restored = await call<Session | null>(id, "", "restore_login");
            if (live && restored) {
              desktopSession(restored);
              authorize(restored);
            }
          } catch (error) {
            if (live) fail(String(error));
          }
        } else authorize({ role: "personal", token: "" });
        if (live) configure(value || Boolean(session));
      })
      .catch((e) => {
        if (live) fail(String(e));
      });
    return () => {
      live = false;
    };
  }, [id, retry]);
  useEffect(() => {
    if (!hosted || auth) return;
    window.addEventListener("hashchange", readInvite);
    return () => window.removeEventListener("hashchange", readInvite);
  }, [auth]);
  useEffect(() => {
    function ended(event: Event) {
      const token = (event as CustomEvent<string>).detail;
      if (token !== (auth?.token ?? savedSession()?.session.token)) return;
      if (hosted) clearSession();
      else desktopSession(null);
      authorize(undefined);
      fail("Session ended. Sign in again.");
    }
    window.addEventListener("probem-session-ended", ended);
    return () => window.removeEventListener("probem-session-ended", ended);
  }, [auth]);
  useEffect(() => {
    if (hosted || !id) return;
    function update() { reload((version) => version + 1); }
    function roleChanged(event: Event) {
      const session = (event as CustomEvent<Session>).detail;
      authorize((current) => current?.token === session.token ? session : current);
    }
    window.addEventListener("probem-session-started", update);
    window.addEventListener("probem-role-changed", roleChanged);
    return () => {
      window.removeEventListener("probem-session-started", update);
      window.removeEventListener("probem-role-changed", roleChanged);
    };
  }, [id]);
  const store = useMemo(
    () => (id ? auth && desktopStore(id, auth) : previewFor(project?.handle)),
    [id, auth, project?.handle],
  );
  async function access(data: Payload) {
    if (!id || busy) return false;
    setBusy(data.provider ? "provider" : "login");
    fail("");
    showNotice("");
    try {
      const op = hosted
        ? data.invite ? "join" : data.device ? "resume" : "login"
        : data.provider ? "identity_login" : data.signup ? "identity_signup" : "login";
      const result: (Session & { device?: string }) | { registered: true; username: string } = hosted && data.passkey
        ? await loginWithPasskey()
        : await call<(Session & { device?: string }) | { registered: true; username: string }>(id, "", op, data);
      if ("registered" in result) {
        showNotice(`Account created. Ask a QA Lead to add ${result.username} to this project.`);
        return true;
      }
      const session: Session = {
        token: result.token,
        role: result.role,
        roles: result.roles,
        username: result.username,
        name: result.name,
        guest: result.guest,
        passkey: result.passkey,
      };
      if (hosted && op !== "resume") {
        try {
          if (result.device) localStorage.setItem(deviceKey(), result.device);
          else localStorage.removeItem(deviceKey());
        } catch {
          /* Storage is optional for the current session. */
        }
      }
      if (hosted) saveSession(await sessionHost(), session);
      else {
        if (data.remember && session.token) {
          try {
            await call(id, session.token, "remember_login");
          } catch (error) {
            showToast(String(error), "error");
          }
        }
        desktopSession(session);
        window.dispatchEvent(new Event("probem-session-started"));
      }
      setInvite("");
      authorize(session);
      configure(true);
      return true;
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
      return false;
    } finally {
      setBusy("");
    }
  }
  if (!store && project?.folder && !hosted && isTauri() && error === missingWorkspace)
    return (
      <section className="reqLogin" aria-label="Project recovery">
        <span className="path">{project.folder}</span>
        <h1>Recover {project.name}</h1>
        <p role="alert">Probem couldn’t find the original .probem folder.</p>
        {confirmNew ? (
          <>
            <p>This creates an empty workspace with a new ID. The project will stop recognizing backups with the old ID.</p>
            <div className="reqButtons">
              <button disabled={!!busy} onClick={() => confirmCreation(false)}>Cancel</button>
              <button className="primary" disabled={!!busy} onClick={() => void recover("fresh_workspace")}>Create empty project</button>
            </div>
          </>
        ) : (
          <>
            <p>Select the backup folder containing .probem, or start a new project here.</p>
            <div className="reqButtons">
              <button className="primary" disabled={!!busy} onClick={() => void recover("restore_backup")}>Restore from backup</button>
              <button disabled={!!busy} onClick={() => { reportRecovery(""); confirmCreation(true); }}>Create new project here</button>
              <button disabled={!!busy} onClick={() => { reportRecovery(""); fail(""); reload((v) => v + 1); }}>Check again</button>
            </div>
          </>
        )}
        {busy && <p role="status">Recovering project…</p>}
        {recoveryError && <p role="alert">{recoveryError}</p>}
      </section>
    );
  if (!store && project)
    return (
      <div className="loginMount">
        {!configured && (error
          ? <p className="loginMessage" role="alert">{error}</p>
          : <p className="loginMessage" role="status">Restoring session…</p>)}
        {configured && (
          <Login
            key={pendingInvite}
            project={project}
            busy={busy}
            act={access}
            invite={pendingInvite}
            error={error}
            notice={notice}
            providers={providers}
            back={backToProjects}
          />
        )}
      </div>
    );
  return (
    store && (
      <Register
        key={auth?.role}
        session={auth}
        otherDrafts={otherDrafts}
        changeSession={(session, signedOut) => {
          if (!hosted) {
            desktopSession(session ?? null);
            if (!session && auth?.token && id) {
              if (!signedOut) void call(id, auth.token, "logout").catch((error) => fail(String(error)));
              window.dispatchEvent(new CustomEvent("probem-session-ended", { detail: auth.token }));
            } else if (session?.role !== auth?.role && session?.token === auth?.token) {
              window.dispatchEvent(new CustomEvent("probem-role-changed", { detail: session }));
            }
          }
          if (hosted && session) {
            const saved = savedSession();
            if (saved?.session.token === session.token)
              saveSession(saved.server, session);
          }
          if (hosted && !session && auth && id) {
            clearSession();
            try {
              if (auth.guest) localStorage.removeItem(deviceKey());
            } catch {
              /* Local storage unavailable. */
            }
            if (!signedOut) void call(
              id,
              auth.token,
              auth.guest && !auth.passkey ? "guest_logout" : "logout",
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
        onActivity={onActivity}
        activityId={project?.id ?? "workspace"}
      />
    )
  );
}
