import { test, expect } from "bun:test";
import { temporaryStore } from "../src/features/requirements/store";
import { fields } from "../src/features/requirements/model";
import { overviewMetrics } from "../src/features/overviewModel";
test("Overview distinguishes mapping, evidence and latest outcomes across retries", async () => {
  const store = temporaryStore();
  for (const title of ["Unmapped", "Mapped", "Archived"])
    await store.save({ ...fields(), title });
  await store.bulk([3], { archived: true });
  await store.addCase({
    req: 2,
    key: "order",
    gate: "mandatory",
    title: "Submit",
    expected: "OK",
  });
  const overview = async () =>
    overviewMetrics((await store.read()).workspace.state);
  expect(await overview()).toMatchObject({
    mapped: 1,
    total: 2,
    planned: 1,
    failures: 0,
  });
  expect((await overview()).gaps).toHaveLength(2);
  await store.command("ready", {
    build: true,
    access: true,
    target: true,
    data: true,
    plugins: true,
  });
  await store.command("manual", {
    case: 1,
    status: "fail",
    evidence: "Timeout",
  });
  expect((await overview()).gaps.map((r) => r.requirement.id)).toEqual([1]);
  expect((await overview()).failures).toBe(1);
  await store.command("manual", {
    case: 1,
    status: "pass",
    evidence: "Receipt",
  });
  const final = await overview();
  expect(final.failures).toBe(0);
  expect(final.outcomes.find((o) => o.id === "pass")?.count).toBe(1);
  expect(final.gaps).toHaveLength(1);
});

import {
  byTestType,
  executionTrend,
  planningProgress,
  activityTarget,
} from "../src/features/overviewModel";
test("Trend uses local calendar dates, preserves retries, and excludes undated and prior revision defects", async () => {
  const store = temporaryStore();
  const { state: s } = (await store.read()).workspace;
  s.revision = 2;
  const at = new Date(2026, 0, 1, 0, 15).toISOString();
  const attempt = {
    id: 1,
    source: "pw",
    status: "fail",
    at,
    case: 1,
    evidence: "Test",
    samples: [],
  };
  s.attempts = [
    attempt,
    { ...attempt, id: 2, status: "pass", retryOf: 1 },
    {
      ...attempt,
      id: 3,
      source: "manual",
      category: "API Testing",
      status: "blocked",
      at: new Date(2025, 11, 31, 23).toISOString(),
    },
  ];
  const defect = { id: 1, case: 1, attempt: 1, title: "Error", status: "open" };
  s.defects = [
    defect,
    { ...defect, id: 2, createdAt: at },
    { ...defect, id: 3, revision: 1, createdAt: at },
  ];
  const trend = executionTrend(s, 7, new Date(2026, 0, 1, 12));
  expect(trend.undated).toBe(1);
  expect(trend.points[6]).toMatchObject({ attempts: 2, defects: 1 });
  expect(trend.points[5]).toMatchObject({ attempts: 1, defects: 0 });
  expect(byTestType(s)).toEqual([
    { page: "Manual API", pass: 0, fail: 0, other: 1 },
    { page: "Playwright", pass: 1, fail: 1, other: 0 },
  ]);
});
test("Overdue work excludes today and completed tasks. Partial capacity stays unknown", async () => {
  const store = temporaryStore();
  await store.savePlanning("resources", [
    { title: "Smoke", owner: "QA", hours: "2.5", capacity: "1" },
    { title: "Regression", owner: "QA", hours: "3" },
  ]);
  await store.savePlanning("schedule", [
    { title: "Smoke", status: "Done", start: "2026-01-01", due: "2026-01-01" },
    { title: "Automation", status: "Planned", start: "2026-01-31", due: "2026-02-01" },
    { title: "Fixture", status: "Blocked", start: "2026-01-31", due: "2026-01-31" },
  ]);
  await store.savePlanning("deliverables", [
    { title: "Smoke report", notes: "Send to QA", evidence: "Review record", status: "Accepted", due: "2025-01-01" },
    { title: "Release report", notes: "Send to owner", status: "In review", due: "2026-01-31" },
  ]);
  const { workspace: w } = await store.read();
  expect(activityTarget(w.history[0])[1]).toBe("Deliverables");
  expect(planningProgress(w.state, "2026-02-01")).toMatchObject({
    hours: 5.5,
    capacity: null,
    overdue: 1,
    done: 1,
    lateDeliverables: 1,
  });
});
