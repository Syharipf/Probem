// Native clients use a stable Pages URL and may omit Origin. Only the
// desktop-registered tunnel may receive the project bearer token.
export async function onRequest({ request, env }) {
  const url = new URL(request.url);
  const origin = request.headers.get("Origin");
  const headers = new Headers({ "Cache-Control": "no-store" });
  const empty = (status) => new Response(null, { status, headers });
  if (origin !== null && (origin !== url.origin || origin !== "https://probem.syharipf.my.id"))
    return empty(403);
  if (request.method !== "POST") {
    headers.set("Allow", "POST");
    return empty(405);
  }
  const auth = request.headers.get("Authorization");
  if (!/^Bearer [rw]_[A-Za-z0-9+/]{22}$/.test(auth || "")) {
    headers.set("WWW-Authenticate", "Bearer");
    return empty(401);
  }
  if (!/^application\/json(?:;|$)/i.test(request.headers.get("Content-Type") || ""))
    return empty(415);
  if (Number(request.headers.get("Content-Length")) > 256 * 1024)
    return empty(413);
  const server = await env.HOSTS?.get("active");
  if (!/^https:\/\/[a-z0-9-]{1,63}\.trycloudflare\.com$/.test(server || ""))
    return empty(503);
  const target = new URL("/mcp", server);
  const project = url.searchParams.get("project");
  if (project) target.searchParams.set("project", project);
  const upstream = new Headers({
    Authorization: auth,
    "Content-Type": "application/json",
    Accept: "application/json, text/event-stream",
  });
  if (origin) upstream.set("Origin", origin);
  const version = request.headers.get("MCP-Protocol-Version");
  if (version !== null) upstream.set("MCP-Protocol-Version", version);
  try {
    const res = await fetch(target, {
      method: "POST",
      headers: upstream,
      body: request.body,
      redirect: "manual",
    });
    if (res.status === 202) return empty(202);
    if (res.status === 401) headers.set("WWW-Authenticate", "Bearer");
    if (!res.headers.get("Content-Type")?.startsWith("application/json"))
      return empty(res.status >= 400 && res.status < 500 ? res.status : 503);
    headers.set("Content-Type", "application/json");
    return new Response(res.body, { status: res.status, headers });
  } catch {
    return empty(503);
  }
}
