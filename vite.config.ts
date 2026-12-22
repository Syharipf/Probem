import { defineConfig, loadEnv } from "vite";

export default defineConfig(({ mode }) => {
  const server =
    mode === "pages"
      ? loadEnv(mode, process.cwd(), "VITE_").VITE_PROBEM_SERVER_URL
      : "";
  if (
    server &&
    (!server.startsWith("https://") || new URL(server).origin !== server)
  ) {
    throw new Error(
      "VITE_PROBEM_SERVER_URL must be an HTTPS origin without a trailing slash.",
    );
  }
  const cloud = server
    ? server + " " + server.replace("https:", "wss:")
    : mode === "pages"
      ? "https://*.trycloudflare.com wss://*.trycloudflare.com"
      : "";
  const headers = {
    "Content-Security-Policy": `default-src 'self'; img-src 'self' data:; connect-src 'self' ${cloud}; style-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'`,
    "Referrer-Policy": "no-referrer",
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
  };
  return {
    define: {
      "import.meta.env.VITE_PROBEM_SERVER_URL": JSON.stringify(server || ""),
    },
    plugins:
      mode === "pages"
        ? [
            {
              name: "pages-headers",
              generateBundle() {
                const rules = Object.entries(headers).map(
                  ([name, value]) => `  ${name}: ${value}`,
                );
                this.emitFile({
                  type: "asset",
                  fileName: "_headers",
                  source: ["/*", ...rules, ""].join("\n"),
                });
              },
            },
          ]
        : [],
    server: {
      fs: {
        deny: [
          "**/.env",
          "**/.env.*",
          "**/*.{crt,pem}",
          "**/.git/**",
          "**/.cargo/**",
          "**/.probem/**",
          "**/*.sqlite*",
        ],
      },
    },
    preview: { headers },
  };
});
