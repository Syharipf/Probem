import { expect, test } from "bun:test";
import { temporaryStore } from "../src/features/requirements/store";
import { fields } from "../src/features/requirements/model";
import { criterionResults } from "../src/features/requirements/criterionStatus";
import { templates } from "../src/features/requirements/criterionTools";

test("only affected cases become stale and every linked test must pass", async () => {
  const store = temporaryStore();
  await store.save({ ...fields(), title: "Access" });
  await store.updateAnalysis(1, { criteria: [templates.Login, { ...templates.Permissions, id: 2 }] });
  for (const [i, criterionId] of [1, 1, 2].entries())
    await store.command("case", { req: 1, title: "Sign in", key: String(i), expected: "OK", gate: "mandatory", criterionId });
  await store.command("ready", { build: true, access: true, data: true, target: true, plugins: true });
  const record = (id: number, status: string) =>
    store.command("manual", { case: id, status, evidence: "Observed" });
  async function status() {
    const data = await store.read();
    return data.items[0].criteria!.map(criterionResults(data.cases, data.attempts));
  }
  await record(1, "pass");
  expect((await status())[0].status).toBe("Not tested");
  await record(2, "blocked");
  expect((await status())[0].status).toBe("Blocked");
  await record(2, "fail");
  expect((await status())[0].status).toBe("Failed");
  await record(2, "pass");
  await record(3, "pass");
  expect((await status())[0].status).toBe("Passed");
  const data = await store.read();
  const criteria = data.items[0].criteria!;
  expect(criterionResults(data.cases, data.attempts, "new-build")(criteria[0]))
    .toEqual({ status: "Not tested", linked: 2, stale: true });
  await store.updateAnalysis(1, { criteria: [{ ...criteria[0], then: "Dashboard opens" }, criteria[1]] });
  expect(await status()).toEqual([
    { status: "Not tested", linked: 2, stale: true },
    { status: "Passed", linked: 1, stale: false },
  ]);
  expect((await store.read()).attempts).toHaveLength(5);
});
