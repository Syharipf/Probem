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

test("Details approval is atomic and edited criteria require a retest", async () => {
  const store = temporaryStore();
  const draft = { ...fields(), title: "Login", source: "PRD", description: "Open dashboard" };
  await store.save(draft);
  await store.save({ ...draft, title: "Logout" });
  const criterion = { id: 1, format: "Text" as const, text: "Signed in", given: "", when: "", then: "" };
  await store.updateAnalysis(1, { criteria: [criterion] });
  await expect(store.bulk([1, 2], { status: "Approved" })).rejects.toThrow("acceptance");
  expect((await store.read()).items[0].status).toBe("Draft");
  await store.bulk([1], { status: "Approved" });
  await store.addCase({ req: 1, key: "auth", title: "Login", expected: "OK", gate: "mandatory" });
  await store.command("ready", { build: true, access: true, target: true, data: true, plugins: true });
  const pass = () => store.command("manual", { case: 1, status: "pass", evidence: "OK" });
  await pass();
  await store.updateAnalysis(1, { criteria: [] });
  const review = await store.read();
  expect(review.items[0].status).toBe("In Review");
  expect(review.cases[0].needsRetest).toBe(true);
  expect(review.workspace.state.metrics.passes).toBe(0);
  await pass();
  expect((await store.read()).cases[0].needsRetest).toBeFalsy();
  expect((await store.read()).workspace.state.metrics.passes).toBe(1);
});

test("Preview assessment, blocking clarification and promoted AC stay linked", async () => {
  const store = temporaryStore();
  await store.save({ ...fields(), title: "Payments" });
  await expect(store.updateAnalysis(1, {
    testability: { checks: { environment: "Blocked" }, notes: "" },
  })).rejects.toThrow("Review notes");
  await store.updateAnalysis(1, {
    testability: { checks: { environment: "Blocked" }, notes: "Need staging",
      owner: "QA Ops", dueDate: "2026-12-28" },
  });
  await store.updateAnalysis(1, { clarifyBlocker: true });
  await expect(store.updateAnalysis(1, { clarifyBlocker: true })).rejects.toThrow("already open");
  await store.updateAnalysis(1, { clarificationReply: { questionId: 1, text: "Staging ready" } });
  const [question] = (await store.read()).items[0].clarifications!;
  expect(question.assignee).toBe("QA Ops");
  await store.updateAnalysis(1, {
    clarifications: [{ ...question, status: "Resolved", answer: "Staging has a seeded order" }],
  });
  await store.updateAnalysis(1, { promoteClarification: 1 });
  let [item] = (await store.read()).items;
  expect(item.criteria?.[0].text).toBe("Staging has a seeded order");
  expect(item.clarifications?.[0].criterionId).toBe(1);
  expect(item.clarifications?.[0].replies?.[0].text).toBe("Staging ready");
  expect(item.testability?.checks).toEqual({});
  await expect(store.updateAnalysis(1, { promoteClarification: 1 })).rejects.toThrow("already has");
  await store.updateAnalysis(1, { criteria: [] });
  [item] = (await store.read()).items;
  expect(item.clarifications?.[0].criterionId).toBeUndefined();
});
