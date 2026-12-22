import { expect, test } from "bun:test";
import { onRequest } from "../functions/mcp";

const endpoint = "https://probem.syharipf.my.id/mcp?project=qa&host=untrusted";
const authorization = "Bearer r_" + "a".repeat(22);

function request(headers = {}, server = "https://active.trycloudflare.com") {
  return onRequest({
    request: new Request(endpoint, {
      method: "POST",
      headers: {
        authorization,
        "content-type": "application/json; charset=utf-8",
        "mcp-protocol-version": "2025-11-25",
        ...headers,
      },
      body: JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }),
    }),
    env: { HOSTS: { get: async () => server } },
  });
}

test("MCP relay forwards only to the registered tunnel and preserves notifications", async () => {
  const original = globalThis.fetch;
  const calls: Request[] = [];
  try {
    globalThis.fetch = (async (url, options) => {
      calls.push(new Request(url, options));
      return new Response(null, { status: 202 });
    }) as typeof fetch;
    expect((await request({ origin: "https://other.example" })).status).toBe(403);
    expect((await request({ authorization: "Bearer session" })).status).toBe(401);
    expect((await request({}, "https://other.example")).status).toBe(503);
    expect(calls).toHaveLength(0);
    expect((await request({ cookie: "ignored" })).status).toBe(202);
    expect(calls).toHaveLength(1);
    const [sent] = calls;
    expect(sent.url).toBe("https://active.trycloudflare.com/mcp?project=qa");
    expect(sent.redirect).toBe("manual");
    expect(sent.headers.get("cookie")).toBeNull();
    expect(sent.headers.get("authorization")).toBe(authorization);
    expect(sent.headers.get("mcp-protocol-version")).toBe("2025-11-25");
    expect(await sent.json()).toMatchObject({ method: "notifications/initialized" });
  } finally {
    globalThis.fetch = original;
  }
});
