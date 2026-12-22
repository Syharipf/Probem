import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { withFixture } from "./fixture.mjs";

await withFixture(async (url) => {
  const { stdout } = await promisify(execFile)("k6", [
    "run",
    "--quiet",
    "--no-usage-report",
    "-e",
    "FIXTURE=" + url,
    "checkout.js",
  ]);
  process.stdout.write(JSON.stringify(JSON.parse(stdout)));
});
