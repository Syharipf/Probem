import { expect, test } from "bun:test";
import type { Attempt, Case } from "../src/workspace";
import { defectAge, failureDraft, latestFailures } from "../src/features/execution/defectModel";

const attempt = (row: Partial<Attempt> & Pick<Attempt, "id" | "status">): Attempt => ({
  case: 1,
  evidence: "",
  samples: [],
  at: "2026-01-01T00:00:00.000Z",
  source: "manual",
  ...row,
});

const testCase = (row: Partial<Case> = {}): Case => ({
  id: 1,
  title: "Checkout",
  req: 1,
  expected: "Order placed",
  gate: "G1",
  key: "C-1",
  ...row,
});

test("a newer pass on another environment does not hide the failure", () => {
  const failed = attempt({ id: 1, status: "fail", environment: { id: "staging" }, evidence: "staging down" });
  const passed = attempt({ id: 2, status: "pass", environment: { id: "production" } });

  expect(latestFailures([failed, passed]).map(row => row.id)).toEqual([1]);
  // Same environment: the newer pass supersedes the older failure.
  expect(latestFailures([failed, attempt({ id: 3, status: "pass", environment: { id: "staging" } })]).map(row => row.id)).toEqual([]);
});

test("failureDraft labels zero-based step 1 as Step 2 and uses the archived procedure", () => {
  const archived = "1. Open cart\n2. Submit order\n3. Confirm";
  const current = testCase({
    version: 3,
    steps: "1. Open cart\n2. Pay now",
    stepExpected: ["cart opens", "payment succeeds"],
    history: [
      {
        version: 1,
        at: "2026-01-01T00:00:00.000Z",
        summary: "Archived",
        snapshot: { steps: archived, stepExpected: ["cart opens", "order submitted"] },
      },
    ],
  });
  const draft = failureDraft(
    attempt({
      id: 1,
      status: "fail",
      caseVersion: 1,
      evidence: "submit button disabled",
      steps: [
        { index: 0, status: "pass" },
        { index: 1, status: "fail", note: "button disabled" },
      ],
    }),
    current,
  );

  expect(draft.title).toBe("Checkout · Step 2 failed");
  expect(draft.reproduction).toContain("Failed at step 2 · Submit order");
  expect(draft.reproduction).toContain("Expected · order submitted");
  expect(draft.reproduction).not.toContain("Pay now");
});

test("defectAge uses the last closed event and never goes negative", () => {
  const base = {
    id: 1,
    case: 1,
    attempt: 1,
    title: "Defect",
    status: "closed" as const,
    createdAt: "2026-01-01T00:00:00.000Z",
    history: [
      { at: "2026-01-02T00:00:00.000Z", status: "open" },
      { at: "2026-01-04T00:00:00.000Z", status: "closed" },
    ],
  };
  expect(defectAge(base, Date.parse("2026-02-01T00:00:00.000Z"))).toBe(3);
  expect(defectAge({ ...base, history: [{ at: "2025-12-01T00:00:00.000Z", status: "closed" }] })).toBe(0);
});
