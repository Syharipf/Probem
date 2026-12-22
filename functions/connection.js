// Only the running host address is stored here. Project traffic goes directly to it.
export async function onRequest({ request, env }) {
  const headers = {
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
  };
  const reply = (status) => new Response(null, { status, headers });
  if (!env.HOSTS) return reply(503);
  if (request.method === "GET") {
    return Response.json(
      { server: await env.HOSTS.get("active") },
      { headers },
    );
  }
  if (!["DELETE", "PUT"].includes(request.method)) return reply(405);
  const auth = request.headers.get("Authorization");
  if (!env.PROBEM_HOST_KEY || !auth) return reply(403);
  const enc = new TextEncoder();
  const actual = enc.encode(auth),
    expected = enc.encode("Bearer " + env.PROBEM_HOST_KEY.trim());
  if (
    actual.length !== expected.length ||
    !crypto.subtle.timingSafeEqual(actual, expected)
  )
    return reply(403);
  if (Number(request.headers.get("Content-Length")) > 100) return reply(413);
  const url = await request.text();
  if (!/^https:\/\/[a-z0-9-]{1,63}\.trycloudflare\.com$/.test(url))
    return reply(400);
  if (request.method === "PUT")
    await env.HOSTS.put("active", url, { expirationTtl: 1800 });
  else if ((await env.HOSTS.get("active")) === url)
    await env.HOSTS.delete("active");
  return reply(204);
}
