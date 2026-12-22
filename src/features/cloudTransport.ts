import { invoke, isTauri } from "@tauri-apps/api/core";
export type CloudUser = { email: string; name: string };
export type CloudStatus = { configured: boolean; user: CloudUser | null };

export async function cloudStatus(): Promise<CloudStatus> {
  if (isTauri()) return invoke("cloud_status");
  return (await import("./webCloud")).status();
}

export async function signIn(
  kind: "google" | "signup" | "email",
  email: string,
  password: string,
): Promise<CloudUser | null> {
  if (!isTauri())
    return (await import("./webCloud")).signIn(kind, email, password);
  if (kind === "google") return invoke("cloud_login");
  return invoke(kind === "signup" ? "cloud_signup" : "cloud_email_login", {
    email,
    password,
  });
}

export async function signOut() {
  if (isTauri()) return invoke<void>("cloud_logout");
  return (await import("./webCloud")).signOut();
}

export async function rpc<T>(
  name: string,
  args: Record<string, unknown> = {},
): Promise<T> {
  if (isTauri())
    return invoke<T>("cloud_rpc", { name: "probem_" + name, args });
  return (await import("./webCloud")).rpc<T>(name, args);
}

export function watchChanges(
  reload: () => void,
  update: (label: string) => void,
) {
  let active = true,
    polling = false;
  let revision: string | undefined;
  let unsubscribe: (() => void) | undefined;
  const desktop = isTauri();
  async function check() {
    if (!active || polling || document.hidden) return;
    polling = true;
    try {
      const next = desktop
        ? await invoke<string>("cloud_watch")
        : await (await import("./webCloud")).revision();
      if (!active) return;
      if (next !== revision) reload();
      revision = next;
      if (desktop) update("Auto-refresh · 5s");
    } catch {
      if (active) {
        update("Updates unavailable");
        reload();
      }
    } finally {
      polling = false;
    }
  }
  if (!desktop)
    void import("./webCloud")
      .then((web) =>
        web.subscribe(
          () => {
            if (active) reload();
          },
          (label) => {
            if (active) update(label);
          },
        ),
      )
      .then((stop) => {
        if (active) unsubscribe = stop;
        else stop();
      })
      .catch(() => {
        if (active) update("Updates unavailable");
      });
  void check();
  const timer = setInterval(check, desktop ? 5000 : 30000);
  document.addEventListener("visibilitychange", check);
  return () => {
    active = false;
    clearInterval(timer);
    unsubscribe?.();
    document.removeEventListener("visibilitychange", check);
  };
}
