import { useEffect, useState } from "react";
import type { Payload } from "./workspace";

export const hosted = ["hosted", "pages"].includes(import.meta.env.MODE);
export let projectSlug = hosted
  ? new URLSearchParams(location.search).get("project")?.trim() || ""
  : "";
export function chooseProject(slug: string) {
  projectSlug = slug.trim();
  const clean = new URL(location.pathname, location.origin);
  if (projectSlug) clean.searchParams.set("project", projectSlug);
  history.replaceState(null, "", clean);
}
export const discoverHost =
  import.meta.env.MODE === "pages" && !import.meta.env.VITE_PROBEM_SERVER_URL;
let activeServer = "";
let relay = false;
async function connectHost() {
  activeServer = await findServer();
  // Probe without credentials before submitting a single-use invite. Never replay a write.
  try {
    const response = await fetch(activeServer + "/", {
      method: "HEAD",
      credentials: "omit",
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(3500),
    });
    relay = !response.ok;
  } catch {
    relay = true;
  }
}
export async function sessionHost(): Promise<string> {
  if (discoverHost && !activeServer) await connectHost();
  return (
    activeServer || import.meta.env.VITE_PROBEM_SERVER_URL || location.origin
  );
}
export async function findServer(): Promise<string> {
  const res = await fetch("/connection", {
    cache: "no-store",
    credentials: "omit",
    redirect: "error",
  });
  if (!res.ok) throw Error("Cannot check server status.");
  const { server } = await res.json();
  if (
    typeof server !== "string" ||
    !/^https:\/\/[a-z0-9-]{1,63}\.trycloudflare\.com$/.test(server)
  )
    throw Error(
      "Server offline. Ask the QA Lead to start Probem on the host computer.",
    );
  return server;
}
function serverURL(path: string, viaRelay = relay) {
  const server = new URL(
    activeServer || import.meta.env.VITE_PROBEM_SERVER_URL || location.origin,
  );
  if (server.origin !== location.origin && server.protocol !== "https:")
    throw Error("Remote workspace requires HTTPS.");
  const url = viaRelay
    ? new URL("/relay" + path, location.origin)
    : new URL(path, server.origin);
  if (viaRelay) url.searchParams.set("host", server.hostname);
  if (projectSlug) url.searchParams.set("project", projectSlug);
  return url;
}
export function mcpEndpoint() {
  // Keep the Pages address stable across tunnel restarts.
  const server = new URL(
    import.meta.env.VITE_PROBEM_SERVER_URL || location.origin,
  );
  const url = new URL("/mcp", server.origin);
  if (projectSlug) url.searchParams.set("project", projectSlug);
  return url.href;
}
const desktopPages = new Set([
  "Project Scripts",
  "UI Automation",
  "Performance Testing",
  "Automation Scripts",
  "Test Data",
  "Variables",
  "Endpoints",
  "Archive",
  "Release Decision",
  "Reports",
  "Workflow",
  "Repositories",
  "Tools & Integrations",
  "CI Workflows",
  "HTTP Client",
  "Newman",
  "OWASP ZAP",
  "Lighthouse",
  "axe-core",
  "Playwright",
  "Cypress",
  "Selenium",
  "JMeter",
  "k6",
]);
export function available(page: string) {
  return !hosted || !desktopPages.has(page);
}

export async function hostCall<T>(
  token: string,
  op: string,
  data: Payload,
): Promise<T> {
  if (
    discoverHost &&
    ["login", "join", "resume", "passkey_login_start"].includes(op)
  )
    await connectHost();
  const response = await fetch(serverURL("/api/" + encodeURIComponent(op)), {
    method: "POST",
    redirect: "error",
    cache: "no-store",
    credentials: "omit",
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: "Bearer " + token } : {}),
    },
    body: JSON.stringify(data),
    signal: ["version", "read"].includes(op)
      ? AbortSignal.timeout(15000)
      : undefined,
  }).catch(() => {
    if (discoverHost) relay = true;
    throw Error("Connection interrupted. Check your connection and try again.");
  });
  if (!response.headers.get("content-type")?.includes("application/json"))
    throw Error("Workspace server unavailable. Check the host address.");
  const result = await response.json();
  if (
    response.status === 401 &&
    token &&
    !["logout", "guest_logout"].includes(op)
  )
    window.dispatchEvent(
      new CustomEvent("probem-session-ended", { detail: token }),
    );
  if (!response.ok) throw new Error(result?.error || "Workspace unavailable");
  return result;
}
export function useLiveVersion(
  token?: string,
  request?: <T>(op: string) => Promise<T | null>,
) {
  const [version, update] = useState<number>();
  useEffect(() => {
    if (!request || (hosted && !token)) return;
    let active = true;
    let checking = false;
    let poll: number;
    let retry: number;
    let socket: WebSocket | undefined;
    let useRelay = relay;
    let receiving = false;
    update(undefined);

    // A tunnel can drop frames without closing the socket. Check over HTTP
    // during outages, when returning to a tab, and occasionally while idle.
    async function check() {
      if (!active || checking || document.hidden) return;
      clearTimeout(poll);
      checking = true;
      try {
        const n = await request!<number>("version");
        if (active && n !== null && Number.isSafeInteger(n)) update(n);
      } catch {
        // Keep the last known version until the next successful check.
      } finally {
        checking = false;
        if (active) schedule();
      }
    }
    function schedule() {
      clearTimeout(poll);
      poll = window.setTimeout(check, receiving ? 10000 : 1500);
    }
    function connect() {
      const url = serverURL("/live", useRelay);
      url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
      try {
        socket = new WebSocket(url);
      } catch {
        retry = window.setTimeout(connect, 5000);
        return;
      }
      socket.onopen = () => {
        if (active) socket?.send(token!);
      };
      socket.onmessage = ({ data }) => {
        const value = Number(data);
        if (!active || !Number.isSafeInteger(value)) return;
        receiving = true;
        update(value);
        schedule();
      };
      socket.onclose = (event) => {
        if (!active) return;
        if (event.code === 4001) {
          window.dispatchEvent(
            new CustomEvent("probem-session-ended", { detail: token }),
          );
          return;
        }
        receiving = false;
        if (discoverHost) useRelay = true;
        void check();
        retry = window.setTimeout(connect, 5000);
      };
    }
    if (hosted) connect();
    schedule();
    document.addEventListener("visibilitychange", check);
    window.addEventListener("online", check);
    return () => {
      active = false;
      document.removeEventListener("visibilitychange", check);
      window.removeEventListener("online", check);
      clearTimeout(poll);
      clearTimeout(retry);
      socket?.close();
    };
  }, [token, request]);
  return version;
}
