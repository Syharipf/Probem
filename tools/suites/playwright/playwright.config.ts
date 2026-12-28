import { defineConfig } from "@playwright/test";

export default defineConfig({
  projects: [{ name: "chromium", use: { browserName: "chromium" } }],
  workers: 1,
  use: { trace: "on", screenshot: "on" },
  outputDir: "/tmp/results",
  reporter: [["json", { outputFile: "/tmp/results.json" }]],
});
