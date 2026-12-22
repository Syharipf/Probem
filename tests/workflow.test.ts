import { expect, test } from "bun:test";
import { temporaryStore } from "../src/features/requirements/store";
import { fields } from "../src/features/requirements/model";
import { schemas, validateEntry } from "../src/features/repository/catalog";

test("Repository validates linked suites, reference values and UTF-8 sizes", () => {
  const row = { title: "Regression", notes: "Smoke tests" };
  expect(validateEntry(schemas["Test Suites"], row, true)).toBeTruthy();
  expect(
    validateEntry(schemas["Test Suites"], { ...row, cases: "1,2" }, true),
  ).toBeUndefined();
  expect(
    validateEntry(schemas.Variables, { ...row, value: "  " }, true),
  ).toBeTruthy();
  expect(
    validateEntry(
      schemas.Scenarios,
      { ...row, notes: "語".repeat(1400) },
      true,
    ),
  ).toBeTruthy();
});
test("Preview preserves procedure, defect history and latest result metrics per project", async () => {
  const store = temporaryStore();
  await store.save({ ...fields(), title: "Checkout" });
  await store.command("case", {
    req: 1,
    title: "Order",
    key: "test",
    expected: "Ok",
    steps: "Click",
    preconditions: "Cart",
    gate: "mandatory",
  });
  const result = (status: string) =>
    store.command("manual", {
      category: "API Testing",
      case: 1,
      status,
      evidence: "Receipt",
    });
  await expect(result("pass")).rejects.toThrow("readiness");
  await store.command("ready", {
    build: true,
    access: true,
    target: true,
    data: true,
    plugins: true,
  });
  await result("fail");
  await store.command("defect", {
    attempt: 1,
    title: "Invalid order",
    severity: "High",
  });
  for (let i = 0; i < 3; i++) await store.command("transition", { id: 1 });
  await result("pass");
  const {
    workspace: { state },
  } = await store.read();
  expect(state.catalog?.caseDetails[0].notes).toBe("Click");
  expect(state.attempts[1].retryOf).toBe(1);
  expect(state.defects[0].status).toBe("closed");
  expect(state.metrics).toEqual({
    planned: 1,
    total: 1,
    mapped: 1,
    passes: 1,
    retries: 1,
    conclusive: 1,
  });
  expect((await temporaryStore().read()).cases).toHaveLength(0);
});
