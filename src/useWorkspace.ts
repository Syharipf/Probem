import { useEffect, useState, useRef } from "react";
import { isTauri } from "@tauri-apps/api/core";
import {
  call,
  type Session,
  type Workspace,
  type Payload,
  type Project,
} from "./workspace";
export type Panel = {
  auth?: Session;
  workspace?: Workspace;
  message?: string;
  error?: string;
  busy?: string;
  configured?: boolean;
  draft?: string;
};


export type Panels = Record<Project, Panel>;
export function useWorkspace(id: Project) {
  const [panels, setPanels] = useState<Panels>({});
  const locked = useRef(new Set<string>());
  const panel = panels[id] ?? {};
  const { auth, workspace: w, busy } = panel;
  const s = w?.state;
  function patch(p: Project, change: Partial<Panel>) {
    setPanels((prev) => ({ ...prev, [p]: { ...prev[p], ...change } }));
  }
  useEffect(() => {
    if (!id || !isTauri() || panel.configured!==undefined) return
    let stale=false
    call<boolean>(id,"","configured")
      .then(configured=>{if(!stale)patch(id,{configured})})
      .catch(e=>{if(!stale)patch(id,{error:String(e)})})
    return ()=>{stale=true}
  },[id,panel.configured])

  async function forget(project:Project){
    const auth=panels[project]?.auth
    if(auth)await call(project,auth.token,'logout')
    setPanels(prev=>{const next={...prev};delete next[project];return next})
  }

  // Re-read the authoritative decision when the next active waiver expires.
  useEffect(() => {
    if (!auth || !s || busy || s.decision !== "Conditional") return;
    const expiry = Math.min(
      ...s.waivers
        .map((w) => Date.parse(w.expires))
        .filter((t) => t > Date.now()),
    );
    const timer = window.setTimeout(
      () => void act("read"),
      Math.min(
        2147483647,
        Number.isFinite(expiry) ? Math.max(0, expiry - Date.now() + 100) : 5000,
      ),
    );
    return () => clearTimeout(timer);
  }, [auth, s, busy]);
  async function act(op: string, data: Payload = {}) {
    if (locked.current.has(id) && op !== "cancel") return;
    if (op === "cancel") {
      try {
        if (auth) await call(id, auth.token, op);
      } catch (e) {
        patch(id, { error: String(e) });
      }
      return;
    }
    locked.current.add(id);
    patch(id, { busy: op, error: "", message: "" });
    try {
      if (op === "logout") {
        if (auth) await call(id, auth.token, op);
        patch(id, { auth: undefined, workspace: undefined, draft: undefined });

        return;
      }
      const session = auth ?? (await call<Session>(id, "", op, data));
      const message =
        auth && op !== "read"
          ? await call<string>(id, session.token, op, {
              ...data,
              version: s?.version,
            })
          : "";
      const workspace = await call<Workspace>(id, session.token, "read");
      patch(id, {
        workspace,
        auth: session,
        configured: true,
        message,
        ...(!auth || op === "restore" ? { draft: workspace.draft } : {}),
      });
    } catch (e) {
      patch(id, { error: String(e) });
      if (auth)
        try {
          patch(id, {
            workspace: await call<Workspace>(id, auth.token, "read"),
          });
        } catch {
          patch(id, {
            error: String(e) + " · Refresh failed. Reopen the workspace.",
          });
        }
    } finally {
      locked.current.delete(id);
      patch(id, { busy: undefined });
    }
  }

  return { panel, panels, patch, act, forget };
}
