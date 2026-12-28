import { call, type Session } from "./workspace";
import { desktopSession } from "./features/tabSession";
import { hosted } from "./hosted";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { useEffect, useRef, useState } from "react";

export const missingWorkspace = "Project folder .probem is missing.";

export type LocalProject = {
  id: string;
  name: string;
  folder: string | null;
  handle?: FileSystemDirectoryHandle;
  open: boolean;
  hidden?: boolean;
};
type Catalog = { items: LocalProject[]; active: string | null };
type Command = "list" | "folder" | "open" | "close" | "remove" | "activate";
// Browser previews keep read-only directory handles in memory for this session.

async function previewCatalog(
  catalog: Catalog,
  op: Command,
  id: string,
): Promise<Catalog> {
  const items = catalog.items;
  if (op === "folder") {
    const browser = window as Window & {
      showDirectoryPicker?: () => Promise<FileSystemDirectoryHandle>;
    };
    if (!browser.showDirectoryPicker)
      throw new Error(
        "This browser cannot open folders. Use Probem desktop or a browser with directory access.",
      );
    const handle = await browser.showDirectoryPicker();
    for (const project of items) {
      if (project.handle && (await handle.isSameEntry(project.handle)))
        return previewCatalog(catalog, "open", project.id);
    }
    const base = handle.name || "Project";
    let name = base;
    let suffix = 2;
    while (items.some((p) => p.name === name))
      name = base + " (" + suffix++ + ")";
    const active = crypto.randomUUID();
    const project: LocalProject = {
      id: active,
      name,
      folder: null,
      open: true,
      handle,
    };
    return { items: [project, ...items], active };
  }
  if (op === "activate") return { ...catalog, active: id || null };
  const updated = items.map((p) =>
    p.id === id ? { ...p, open: op === "open", hidden: op === "remove" } : p,
  );
  const active =
    op === "open"
      ? id
      : catalog.active === id
        ? (updated.find((p) => p.open)?.id ?? null)
        : catalog.active;
  return { items: updated, active };
}

export function useProjects() {
  const [catalog, setCatalog] = useState<Catalog>(
    hosted
      ? {
          items: [
            { id: "host", name: "Team workspace", open: true, folder: null },
          ],
          active: "host",
        }
      : { items: [], active: null },
  );
  const [failure, fail] = useState("");
  const [pending, setPending] = useState(false);
  const lock = useRef(false);
  const deferredProject = useRef<string | null>(null);
  const order = useRef<string[]>([]);
  async function command(op: Command, id = "") {
    if (lock.current) return false;
    lock.current = true;
    setPending(true);
    fail("");
    try {
      const next = isTauri()
        ? await invoke<Catalog>("projects", { op, id, name: "", session: "" })
        : await previewCatalog(catalog, op, id);
      if (
        isTauri() &&
        op === "list" &&
        next.active &&
        next.items.some((item) => item.open && item.id === next.active)
      ) {
        try {
          if (await call<boolean>(next.active, "", "configured")) {
            const remembered = await call<Session | null>(next.active, "", "restore_login");
            if (remembered) desktopSession(remembered);
            else deferredProject.current = next.active;
          }
        } catch (e) {
          const message = e instanceof Error ? e.message : String(e);
          if (message !== missingWorkspace) {
            deferredProject.current = next.active;
            fail(message);
          }
        }
      }
      // A cancelled folder picker can return the previously active locked tab.
      if (op === "activate" || op === "open" || next.active !== deferredProject.current)
        deferredProject.current = null;
      if (deferredProject.current) next.active = null;
      const open = next.items
        .filter((item) => item.open)
        .map((item) => item.id);
      order.current = [...new Set([...order.current, ...open])].filter((key) =>
        open.includes(key),
      );
      setCatalog(next);
      return true;
    } catch (e) {
      if (!(e instanceof DOMException && e.name === "AbortError"))
        fail(e instanceof Error ? e.message : String(e));
      return false;
    } finally {
      lock.current = false;
      setPending(false);
    }
  }
  useEffect(() => {
    if (isTauri()) void command("list");
  }, []);
  const openProjects = catalog.items
    .filter((p) => p.open)
    .sort((a, b) => order.current.indexOf(a.id) - order.current.indexOf(b.id));
  const current = openProjects.find((p) => p.id === catalog.active);
  function openFolder() {
    void command("folder");
  }
  function visit(id: string) {
    void command(
      id && !openProjects.some((t) => t.id === id) ? "open" : "activate",
      id,
    );
  }
  return {
    items: catalog.items.filter((p) => !p.hidden),
    current,
    openProjects,
    command,
    openFolder,
    visit,
    failure,
    fail,
    pending,
  };
}
export type ProjectManager = ReturnType<typeof useProjects>;
