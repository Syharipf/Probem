import { defineConfig, loadEnv } from "vite";

export default defineConfig(({ mode }) => {
  const { VITE_SUPABASE_URL: url, VITE_SUPABASE_PUBLISHABLE_KEY: key } =
    loadEnv(mode, process.cwd(), "VITE_");
  const cloud = /^https:\/\/[a-z0-9-]+\.supabase\.co$/.test(url)
    ? url + " " + url.replace("https:", "wss:")
    : "";
  const headers = {
    "Content-Security-Policy": `default-src 'self'; img-src 'self' data:; connect-src 'self' ${cloud}; style-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'`,
    "Referrer-Policy": "no-referrer",
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
  };
  if (
    mode === "pages" &&
    (!cloud || !/^sb_publishable_[a-zA-Z0-9_-]+$/.test(key ?? ""))
  ) {
    throw new Error(
      "Set VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY for Cloudflare Pages.",
    );
  }
  return {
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
