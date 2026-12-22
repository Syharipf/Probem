import { chromium } from "playwright-core";
import axe from "axe-core";
import { withFixture } from "./fixture.mjs";

await withFixture(async (url) => {
  const browser = await chromium.launch({
    executablePath: process.env.CHROME_BIN,
  });
  try {
    const page = await browser.newPage();
    await page.goto(url);
    await page.addScriptTag({ content: axe.source });
    const report = await page.evaluate(() => window.axe.run());
    process.stdout.write(JSON.stringify(report));
  } finally {
    await browser.close();
  }
});
