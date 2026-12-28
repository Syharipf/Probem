import { expect, test } from "bun:test";
import {
  estimateHours,
  resourceSignals,
  scheduleSignals,
} from "../src/features/planning/insights";

const localDate = (offset: number) => {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  return [
    d.getFullYear(),
    String(d.getMonth() + 1).padStart(2, "0"),
    String(d.getDate()).padStart(2, "0"),
  ].join("-");
};

test("estimateHours averages actual hours per case", () => {
  const rows = [
    { actualHours: "10", caseCount: "3" },
    { actualHours: "6", caseCount: "6" },
    { actualHours: "50", caseCount: "0" },
    { actualHours: "0", caseCount: "100" },
  ];
  // (10 + 6) / (3 + 6) * 2 = 3.555... -> 3.56
  expect(estimateHours(rows, 2)).toBe(3.56);
  expect(estimateHours(rows, 0)).toBeUndefined();
  expect(estimateHours([], 5)).toBeUndefined();
  expect(estimateHours([{ actualHours: "0", caseCount: "0" }], 5)).toBeUndefined();
});

test("resourceSignals flags actual effort, capacity and conflicts", () => {
  const row = {
    owner: " Dev ",
    week: "2026-01-05",
    hours: "5",
    retestHours: "2",
    regressionHours: "1",
    actualHours: "9",
    weeklyCapacity: "10",
  };
  expect(resourceSignals([row], row)).toEqual([
    "Actual effort exceeds planned effort",
  ]);

  const over = { ...row, actualHours: "0" };
  expect(
    resourceSignals([over, { owner: "dev", week: "2026-01-05", hours: "5" }], over),
  ).toEqual(["Weekly capacity exceeded · 13 h planned"]);

  const conflict = { ...row, actualHours: "0", weeklyCapacity: "20" };
  expect(
    resourceSignals([conflict, { owner: "Dev", week: "2026-01-05", hours: "1", weeklyCapacity: "10" }], conflict),
  ).toEqual(["Conflicting weekly capacity entries"]);

  expect(resourceSignals([{ ...row, week: "" }], { ...row, week: "" })).toEqual([
    "Actual effort exceeds planned effort",
  ]);
  expect(resourceSignals([], {})).toEqual([]);
});

test("scheduleSignals flags overdue, imminent and dependency risks", () => {
  const row = { id: "1", title: "Test", status: "Planned", start: "2026-02-01", due: "2000-01-01" };
  expect(scheduleSignals(row, [row], [])).toEqual(["Overdue milestone"]);
  expect(scheduleSignals({ ...row, status: "Done" }, [], [])).toEqual([]);

  const soon = { ...row, due: localDate(1) };
  expect(scheduleSignals(soon, [soon], [])).toEqual(["Due within 3 days"]);

  const depBlocked = { id: "2", title: "Build", status: "Blocked", start: "2026-01-01", due: "2026-01-15" };
  const withDep = { ...row, due: "2099-01-01", dependencyIds: "2" };
  expect(scheduleSignals(withDep, [withDep, depBlocked], [])).toEqual([
    "Dependency at risk · Build",
  ]);

  const depLateStart = { id: "3", title: "Env", status: "Planned", start: "2099-02-01", due: "2099-01-01" };
  const withLate = { ...row, start: "2098-12-01", due: "2099-01-15", dependencyIds: "3" };
  expect(scheduleSignals(withLate, [withLate, depLateStart], [])).toEqual([
    "Dependency at risk · Env",
  ]);
});

test("scheduleSignals flags weekly capacity overflow across owner rows", () => {
  const row = {
    id: "1",
    title: "Test",
    owner: "Dev",
    status: "Planned",
    start: "2099-01-05",
    due: "2099-01-09",
    effortHours: "10",
  };
  const other = { ...row, id: "2", title: "Retest" };
  const resources = [{ owner: "dev", week: "2099-01-07", weeklyCapacity: "8" }];
  expect(scheduleSignals(row, [row], resources)).toEqual([
    "Schedule exceeds weekly capacity · 2099-01-05",
  ]);
  expect(scheduleSignals(row, [row, other], resources)).toContain(
    "Schedule exceeds weekly capacity · 2099-01-05",
  );
  expect(
    scheduleSignals(row, [row], [{ owner: "Dev", week: "2099-01-19", weeklyCapacity: "8" }]),
  ).toEqual([]);
  expect(scheduleSignals(row, [row], [{ owner: "Dev", week: "2099-01-07" }])).toEqual([]);
});
