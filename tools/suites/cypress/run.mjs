import { writeFileSync } from "node:fs";
import cypress from "cypress";
import { withFixture } from "./fixture.mjs";
await withFixture(async (baseUrl) => {
  const results = await cypress.run({
    quiet: true,
    config: { baseUrl },
  });
  if (
    results.totalTests !== 1 ||
    results.totalPassed + results.totalFailed !== 1
  )
    throw new Error("Incomplete Cypress run");
  const result = results.totalFailed
    ? '<failure message="Checkout failed"/>'
    : "";
  writeFileSync(
    "/tmp/checkout.xml",
    `<testsuite name="cypress" tests="1"><testcase classname="cart" name="Checkout">${result}</testcase></testsuite>`,
  );
});
