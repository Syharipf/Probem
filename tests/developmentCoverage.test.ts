import { expect, test } from "bun:test";
import { fields } from "../src/features/requirements/model";
import { buildCoverage, coverageTotals } from "../src/features/repository/coverageModel";
import type { Attempt, Case, Criterion, Requirement, Risk } from "../src/workspace";
import type { TraceData } from "../src/features/requirements/trace";

const criterion = (caseIds?: number[]): Criterion => ({
  id: 1, format: "Text", text: "Works", given: "", when: "", then: "", caseIds,
});
const risk = (caseIds?: number[]): Risk => ({
  id: 1, title: "Risk", description: "", category: "Functional", likelihood: 3,
  impact: 3, mitigation: "", status: "Open", caseIds,
});
const requirement = (r: Partial<Requirement> = {}): Requirement => ({
  ...fields(), id: 1, title: "Req", criteria: [criterion([1])], ...r,
});
const scenario = (c: Partial<Case> = {}): Case => ({
  id: 1, title: "T", req: 1, expected: "OK", gate: "mandatory", key: "1", ...c,
});
const attempt = (a: Partial<Attempt> = {}): Attempt => ({
  id: 1, case: 1, status: "pass", evidence: "", samples: [], at: "", source: "manual", build: "b2", ...a,
});
const data = (over: Partial<TraceData> = {}): TraceData => ({
  revision: 1, items: [requirement()], cases: [scenario()], attempts: [attempt()], defects: [], ...over,
});
const all = { build: "b2", source: "all", role: "all" } as const;

test("unmapped criterion blocks overall Passed", () => {
  const rows = buildCoverage({ ...data(), items: [requirement({ criteria: [criterion([1]), criterion()] })] }, all);
  expect(rows[0].criteria.map((c) => c.status)).toEqual(["Passed", "Unmapped"]);
  expect(rows[0].status).toBe("Incomplete");
  expect(coverageTotals(rows).approvedCoverage).toBe(0);
});

test("old build/version attempts are excluded from current coverage", () => {
  const rows = buildCoverage(data({
    attempts: [
      attempt({ id: 1, build: "b1" }),
      attempt({ id: 2, build: "b2", caseVersion: 2 }),
    ],
    cases: [scenario({ version: 3 })],
  }), all);
  expect(rows[0].cases[0].current).toBeUndefined();
  expect(rows[0].status).toBe("Needs retest");
  expect(coverageTotals(rows)).toMatchObject({ attempted: 0, approvedCoverage: 0, passedCriteria: 0 });
});

test("risk case manual/automatic filter", () => {
  const riskItem = [requirement({ risks: [risk([1])] })];
  const rows = buildCoverage(data({
    items: riskItem,
    attempts: [
      attempt({ id: 1, source: "manual" }),
      attempt({ id: 2, source: "automatic" }),
    ],
  }), all);
  const manual = coverageTotals(buildCoverage(data({
    items: riskItem,
    attempts: [attempt({ id: 1, source: "manual" })],
  }), { ...all, source: "manual" }));
  const automatic = coverageTotals(buildCoverage(data({
    items: riskItem,
    attempts: [attempt({ id: 2, source: "automatic" })],
  }), { ...all, source: "automatic" }));
  expect(manual).toMatchObject({ manual: 1, automatic: 0, testedRisks: 1 });
  expect(automatic).toMatchObject({ manual: 0, automatic: 1, testedRisks: 1 });
  expect(coverageTotals(rows)).toMatchObject({ manual: 1, automatic: 1 });
});
