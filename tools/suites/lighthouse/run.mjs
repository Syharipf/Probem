import lighthouse from "lighthouse";
import { launch } from "chrome-launcher";
import { withFixture } from "./fixture.mjs";

await withFixture(async (url) => {
  const browser = await launch({
    chromePath: process.env.CHROME_BIN,
    chromeFlags: [
      "--headless",
      "--no-sandbox",
      "--disable-gpu",
      "--disable-dev-shm-usage",
    ],
  });
  try {
    const result = await lighthouse(url, {
      port: browser.port,
      onlyCategories: ["accessibility"],
      logLevel: "error",
    });
    if (!result || result.lhr.runtimeError)
      throw new Error("Incomplete Lighthouse report");
    process.stdout.write(JSON.stringify(result.lhr));
  } finally {
    await browser.kill();
  }
});
