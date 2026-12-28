import { expect, test } from "bun:test";
import type { Attempt, Case } from "../src/workspace";
import {
  compareRuns,
  getRunCases,
  outcomeForSteps,
  type RunStep,
  type TestRun,
} from "../src/features/execution/runResults";

const caseRow = (id: number, version = 1, datasetIds?: string[]): Case => ({
  id,
  title: `Case ${id}`,
  req: 1,
  expected: "",
  gate: "mandatory",
  key: `C-${id}`,
  version,
  datasetIds,
});

const attemptRow = (id: number, overrides: Partial<Attempt> = {}): Attempt => ({
  id,
  case: 1,
  status: "pass",
  evidence: "",
  samples: [],
  at: "2026-01-01T00:00:00Z",
  source: "manual",
  runId: "r1",
  build: "b1",
  ...overrides,
} as Attempt);

const runRow = (overrides: Partial<TestRun> = {}): TestRun => ({
  id: "r1",
  title: "Run",
  build: "b1",
  revision: 1,
  status: "Open",
  createdAt: "2026-01-01T00:00:00Z",
  assignments: [{ caseId: 1 }],
  ...overrides,
});

test("getRunCases filters by run ID, build, and case version", () => {
  const run = runRow();
  const cases = [caseRow(1, 2)];
  const attempts = [
    attemptRow(1, { runId: "r2" }),
    attemptRow(2, { build: "b2" }),
    attemptRow(3, { caseVersion: 1, status: "fail" }),
    attemptRow(4, { caseVersion: 2, status: "pass" }),
  ];

  expect(getRunCases(run, attempts, cases)[0].attempts.map(a => a.id)).toEqual([4]);
  expect(getRunCases(run, attempts, cases, true)[0].attempts.map(a => a.id)).toEqual([3, 4]);
});

test("getRunCases matches attempts to dataset variants and latest per dataset", () => {
  const run = runRow();
  const cases = [caseRow(1, 1, ["d1", "d2"])];
  const attempts = [
    attemptRow(1, { datasetId: "d1", status: "fail" }),
    attemptRow(2, { datasetId: "d1", status: "pass" }),
    attemptRow(3, { datasetId: "other", status: "blocked" }),
  ];

  const [row] = getRunCases(run, attempts, cases);
  expect(row.attempts.map(a => a.id)).toEqual([1, 2, 3]);
  expect(row.latest?.map(a => a?.id)).toEqual([2, undefined]);
  expect(row.outcome).toBe("partial");

  const [withSecond] = getRunCases(
    run,
    [...attempts, attemptRow(4, { datasetId: "d2", status: "pass" })],
    cases,
  );
  expect(withSecond.outcome).toBe("pass");
});

test("getRunCases derives fail, blocked, not run, skipped, and assignment-less cases", () => {
  const run = runRow({
    assignments: [{ caseId: 1 }, { caseId: 2 }, { caseId: 3 }, { caseId: 4 }],
  });
  const cases = [caseRow(1), caseRow(2), caseRow(3), caseRow(4), caseRow(5)];
  const attempts = [
    attemptRow(1, { case: 1, status: "pass" }),
    attemptRow(2, { case: 1, status: "blocked" }),
    attemptRow(3, { case: 2, status: "skipped" }),
  ];

  const rows = getRunCases(run, attempts, cases);
  expect(rows.map(row => [row.assignment.caseId, row.outcome])).toEqual([
    [1, "blocked"],
    [2, "skipped"],
    [3, "not run"],
    [4, "not run"],
  ]);
  expect(rows[0].attempts.map(a => a.id)).toEqual([1, 2]);

  const [failed] = getRunCases(
    runRow({ assignments: [{ caseId: 1 }] }),
    [attemptRow(5, { case: 1, status: "pass" }), attemptRow(6, { case: 1, status: "fail" })],
    cases,
  );
  expect(failed.outcome).toBe("fail");
});

test("a different environment cannot hide an unresolved failure and archived outcomes remain available", () => {
  const run = runRow();
  const cases = [caseRow(1)];
  const attempts = [
    attemptRow(1, { environment: { id: "staging" }, status: "fail" }),
    attemptRow(2, { environment: { id: "local" }, status: "pass" }),
  ];
  expect(getRunCases(run, attempts, cases)[0].outcome).toBe("fail");
  const archived = runRow({ status: "Completed", summary: [{ caseId: 1, outcome: "fail" }] });
  expect(getRunCases(archived, [], cases)[0].outcome).toBe("fail");
});

test("compareRuns classifies new issues, recovered, and remaining", () => {
  const run = runRow({
    assignments: [{ caseId: 1 }, { caseId: 2 }, { caseId: 3 }, { caseId: 4 }],
  });
  const cases = [caseRow(1), caseRow(2), caseRow(3), caseRow(4)];
  const previous = getRunCases(
    run,
    [
      attemptRow(1, { case: 1, status: "blocked" }),
      attemptRow(2, { case: 2, status: "pass" }),
      attemptRow(3, { case: 3, status: "fail" }),
      attemptRow(4, { case: 4, status: "pass" }),
    ],
    cases,
  );
  const current = getRunCases(
    run,
    [
      attemptRow(5, { case: 1, status: "fail" }),
      attemptRow(6, { case: 2, status: "pass" }),
      attemptRow(7, { case: 3, status: "pass" }),
      attemptRow(8, { case: 4, status: "blocked" }),
    ],
    cases,
  );

  const diff = compareRuns(previous, current);
  expect(diff.newIssues.map(row => row.assignment.caseId)).toEqual([4]);
  expect(diff.recovered.map(row => row.assignment.caseId)).toEqual([3]);
  expect(diff.remaining.map(row => row.assignment.caseId)).toEqual([1]);
});

test("outcomeForSteps prioritizes statuses and returns undefined when empty", () => {
  const steps = (...statuses: RunStep["status"][]): RunStep[] =>
    statuses.map((status, index) => ({ index, status }));

  expect(outcomeForSteps([])).toBeUndefined();
  expect(outcomeForSteps(steps("pass", "skipped"))).toBe("skipped");
  expect(outcomeForSteps(steps("pass", "blocked", "fail"))).toBe("fail");
  expect(outcomeForSteps(steps("pass"))).toBe("pass");
});
