import { projectSlug } from "../hosted";
import type { Session } from "../workspace";

const key = () => JSON.stringify(["probem.session", projectSlug || "main"]);
const hostKey = JSON.stringify(["probem.session", "installation"]);
let desktop: Session | undefined;

export function desktopSession(session?: Session | null) {
  if (session !== undefined) desktop = session?.token ? session : undefined;
  return desktop;
}

// Keep credentials in this tab only. Never send a saved token to a new tunnel.
export function savedSession():
  { server: string; session: Session } | undefined {
  try {
    const saved = JSON.parse(sessionStorage.getItem(key()) ?? sessionStorage.getItem(hostKey) ?? "null");
    const session = saved?.session;
    if (
      typeof saved?.server === "string" &&
      typeof session?.token === "string" &&
      session.token &&
      typeof session.username === "string" &&
      ["owner", "lead", "tester", "developer", "viewer", "pm"].includes(session.role)
    )
      return saved;
  } catch {
    // Storage can be unavailable in private browsing.
  }
}

export function saveSession(server: string, session: Session) {
  try {
    sessionStorage.setItem(session.guest ? key() : hostKey, JSON.stringify({ server, session }));
    if (!session.guest) sessionStorage.removeItem(key());
  } catch {
    // Login still works without reload persistence.
  }
}

export function clearSession() {
  try {
    sessionStorage.removeItem(key());
    sessionStorage.removeItem(hostKey);
  } catch {
    // Storage unavailable.
  }
}
