// Only forward same-origin requests to the tunnel registered by the desktop.
export async function onRequest({ request, env }) {
  const url = new URL(request.url);
  const origin = request.headers.get("Origin");
  if (origin !== url.origin || origin !== "https://probem.syharipf.my.id")
    return new Response(null, { status: 403 });
  const path = url.pathname.slice("/relay".length);
  const socket =
    path === "/live" &&
    request.method === "GET" &&
    request.headers.get("Upgrade")?.toLowerCase() === "websocket";
  if (
    !socket &&
    !(
      request.method === "POST" &&
      /^\/api\/[a-z_]+$/.test(path) &&
      request.headers.get("Content-Type") === "application/json"
    )
  )
    return new Response(null, { status: 400 });
  const server = await env.HOSTS.get("active");
  const offline = () =>
    Response.json(
      {
        error:
          "Workspace connection unavailable. Wait a moment, then reopen the invitation.",
      },
      { status: 503, headers: { "Cache-Control": "no-store" } },
    );
  if (
    !/^https:\/\/[a-z0-9-]{1,63}\.trycloudflare\.com$/.test(server) ||
    url.searchParams.get("host") !== new URL(server).hostname
  )
    return offline();
  const target = new URL(path, server);
  const project = url.searchParams.get("project");
  if (project) target.searchParams.set("project", project);
  const headers = new Headers({ Origin: origin });
  for (const k of [
    "Content-Type",
    "Authorization",
    "Upgrade",
    "Sec-WebSocket-Key",
    "Sec-WebSocket-Version",
    "Sec-WebSocket-Protocol",
  ]) {
    const v = request.headers.get(k);
    if (v) headers.set(k, v);
  }
  try {
    const res = await fetch(target.toString(), {
      method: request.method,
      headers,
      body: socket ? undefined : request.body,
      redirect: "manual",
    });
    if (socket && res.status === 101) return res;
    if (!res.headers.get("content-type")?.includes("application/json"))
      return offline();
    return new Response(res.body, {
      status: res.status,
      headers: {
        "Content-Type": "application/json",
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch {
    return offline();
  }
}
