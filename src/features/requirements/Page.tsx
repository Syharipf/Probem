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
  const id = isTauri() ? project?.id : undefined;
  const [configured, configure] = useState<boolean>();
  const [auth, authorize] = useState<Session>();
  const [busy, setBusy] = useState("");
  const [error, fail] = useState("");
  useEffect(() => {
    if (!id) return;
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
    if (id && auth?.token)
      return () => {
        void call(id, auth.token, "logout").catch(() => {});
      };
  }, [id, auth]);
  const store = useMemo(
    () => (id ? auth && desktopStore(id, auth) : previewFor(project?.handle)),
    [id, auth, project?.handle],
  );
  async function access(data: Payload) {
    if (!id || busy) return;
    setBusy("login");
    fail("");
    try {
      authorize(await call<Session>(id, "", "login", data));
      configure(true);
    } catch (e) {
      fail(String(e));
    } finally {
      setBusy("");
    }
  }
  if (!store && project)
    return (
      <div className="reqLogin">
        {error && <div role="alert">{error}</div>}
        {configured && <Login project={project} busy={busy} act={access} />}
      </div>
    );
  return (
    store && (
      <Register
        key={auth?.role}
        session={auth}
        changeSession={(session) => {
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
        project={project?.name ?? "Workspace"}
        guard={guard}
        accountSlot={accountSlot}
        projectId={id}
      />
    )
  );
}
