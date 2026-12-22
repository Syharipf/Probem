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
function serverURL(path: string) {
  const server = new URL(
    activeServer || import.meta.env.VITE_PROBEM_SERVER_URL || location.origin,
  );
  if (server.origin !== location.origin && server.protocol !== "https:")
    throw Error("Remote workspace requires HTTPS.");
  const url = relay
    ? new URL("/relay" + path, location.origin)
    : new URL(path, server.origin);
  if (relay) url.searchParams.set("host", server.hostname);
  if (projectSlug) url.searchParams.set("project", projectSlug);
  return url;
}
export function mcpEndpoint() {
  // Keep the Pages address stable across tunnel restarts.
  const server = new URL(import.meta.env.VITE_PROBEM_SERVER_URL || location.origin);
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
  "Integrations",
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
  }).catch(() => {
    if (discoverHost) relay = true;
    throw Error(
      "Connection interrupted. Check the server and reopen your invitation.",
    );
  });
  if (!response.headers.get("content-type")?.includes("application/json"))
    throw Error("Workspace server unavailable. Check the host address.");
  const result = await response.json();
  if (
    response.status === 401 &&
    token &&
    !["logout", "guest_logout"].includes(op)
  )
    window.dispatchEvent(new Event("probem-session-ended"));
  if (!response.ok) throw new Error(result?.error || "Workspace unavailable");
  return result;
}
export function useLiveVersion(
  token?: string,
  request?: <T>(op: string) => Promise<T | null>,
) {
  const [version, update] = useState<number>();
  useEffect(() => {
    if (!token && hosted) return;
    if (!hosted) {
      if (!request) return;
      let done = false,
        timeout: number;
      async function check() {
        try {
          if (!document.hidden) {
            const n = await request!<number>("version");
            if (!done && n !== null) update(n);
          }
        } catch {
          /* Retry when the local database becomes available. */
        }
        if (!done) timeout = window.setTimeout(check, 1500);
      }
      void check();
      return () => {
        done = true;
        clearTimeout(timeout);
      };
    }
    let active = true,
      timer: number,
      socket: WebSocket;
    function connect() {
      const url = serverURL("/live");
      url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
      socket = new WebSocket(url);
      socket.onopen = () => socket.send(token!);
      socket.onmessage = ({ data }) => {
        const value = Number(data);
        if (active && Number.isSafeInteger(value)) update(value);
      };
      socket.onclose = (event) => {
        if (active && event.code === 4001) {
          window.dispatchEvent(new Event("probem-session-ended"));
          return;
        }
        if (active) {
          if (discoverHost) relay = true;
          update(undefined);
          timer = window.setTimeout(connect, 3000);
        }
      };
    }
    connect();
    return () => {
      active = false;
      clearTimeout(timer);
      socket.close();
    };
  }, [token, request]);
  return version;
}
