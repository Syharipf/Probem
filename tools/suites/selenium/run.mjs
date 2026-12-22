import { Builder, By } from "selenium-webdriver";
import chrome from "selenium-webdriver/chrome.js";
import { withFixture } from "./fixture.mjs";

await withFixture(async (url) => {
  const options = new chrome.Options()
    .setChromeBinaryPath(process.env.CHROME_BIN)
    .addArguments("--no-sandbox", "--headless", "--disable-dev-shm-usage");
  const driver = await new Builder()
    .forBrowser("chrome")
    .setChromeService(new chrome.ServiceBuilder("/usr/bin/chromedriver"))
    .setChromeOptions(options)
    .build();
  try {
    await driver.get(url);
    await driver.findElement(By.css("button")).click();
    const passed =
      (await driver.findElement(By.css("output")).getText()) === "Order placed";
    const result = passed ? "" : '<failure message="Missing confirmation"/>';
    process.stdout.write(
      `<testsuite name="selenium" tests="1"><testcase classname="cart" name="Checkout">${result}</testcase></testsuite>`,
    );
  } finally {
    await driver.quit();
  }
});
