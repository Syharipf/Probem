import { expect, test } from "bun:test";
import { fields } from "../src/features/requirements/model";
import { buildTrace, type TraceData } from "../src/features/requirements/trace";
import type { Attempt, Case, Requirement } from "../src/workspace";

const item = (
  id: number,
  dependencies: number[] = [],
  archived = false,
): Requirement => ({
  ...fields(),
  title: "Requirement " + id,
  id,
  dependencies,
  archived,
});
const scenario = (id: number): Case => ({
  id,
  title: "Test " + id,
  req: 1,
  expected: "OK",
  gate: "mandatory",
  key: String(id),
});
const attempt = (id: number, status: string, caseId = id): Attempt => ({
  id,
  case: caseId,
  status,
  at: "",
  samples: [],
  evidence: "",
  source: "manual",
});
const data: TraceData = {
  revision: 2,
  items: [item(1)],
  cases: [],
  attempts: [],
  defects: [],
};

test("archived dependencies remain visible without contributing rows or dependents", () => {
  const items = [item(1, [2, 3]), item(2), item(3, [2], true)];
  const rows = buildTrace({ ...data, items });
  expect(rows).toHaveLength(2);
  expect(rows[0].dependencies).toEqual(items.slice(1));
  expect(rows[1].dependents).toEqual([items[0]]);
  expect(rows[0].result).toBe("Unmapped");
});

test("retries retain attempts, and previous revisions cannot reuse current attempt IDs", () => {
  const attempts = [attempt(1, "fail"), attempt(2, "pass", 1)];
  const defect = {
    id: 1,
    case: 1,
    attempt: 1,
    title: "Issue",
    status: "closed",
  };
  const current = { ...defect, id: 2, revision: 2 };
  const [row] = buildTrace({
    ...data,
    cases: [scenario(1)],
    attempts,
    defects: [{ ...defect, id: 3, revision: 1 }, defect, current],
  });
  expect(row.cases[0].attempts).toEqual(attempts);
  expect(row.cases[0].latest).toEqual(attempts[1]);
  expect(row.cases[0].defects).toEqual([defect, current]);
  expect(row.result).toBe("Passed");
});

test("requirement results reflect all mapped cases and ignore unrelated attempts", () => {
  const result = (...statuses: string[]) =>
    buildTrace({
      ...data,
      cases: [scenario(1), scenario(2)],
      attempts: [
        attempt(3, "fail"),
        ...statuses.map((s, i) => attempt(i + 1, s)),
      ],
    })[0].result;
  expect(result()).toBe("Not run");
  expect(result("pass")).toBe("Incomplete");
  expect(result("pass", "pass")).toBe("Passed");
  expect(result("pass", "skipped")).toBe("Incomplete");
  expect(result("unknown", "pass")).toBe("Incomplete");
  expect(result("blocked", "pass")).toBe("Blocked");
  expect(result("blocked", "fail")).toBe("Failed");
});
