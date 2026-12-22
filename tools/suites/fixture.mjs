import { createServer } from "node:http";
import { once } from "node:events";

const checkout = `<!doctype html>
<html lang="en"><head><title>Checkout</title>
<style>body { color: #202020; background: white; }</style>
</head><body><main><h1>Checkout</h1>
<button onclick="this.disabled = true; document.querySelector('output').textContent = 'Order placed'">Place order</button>
<output></output></main></body></html>`;

// Serve the fixture only inside this run's network namespace.
export async function withFixture(test) {
  const server = createServer((_, response) => {
    response.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
    response.end(checkout);
  });
  server.listen(0, "127.0.0.1");
  try {
    await once(server, "listening");
    await test("http://127.0.0.1:" + server.address().port + "/");
  } finally {
    server.close();
    server.closeAllConnections();
  }
}
