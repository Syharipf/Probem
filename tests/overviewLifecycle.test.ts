import { expect, test } from "bun:test";
import { lifecycle } from "../src/features/overviewLifecycle";
import { previewWorkflow } from "../src/features/previewWorkflow";
import { stages } from "../src/navigation";
import { fields } from "../src/features/requirements/model";
test("Lifecycle covers each sidebar destination once on an empty project", () => {
  const stagesView = lifecycle(previewWorkflow([], []).read(undefined, {}));
  const items = stagesView.flatMap((s) => s.items);
  expect(stagesView).toHaveLength(6);
  expect(items.map((i) => i.page)).toEqual(
    stages.flatMap((s) =>
      s.menus.flatMap(([menu, , children]) => children ?? [menu]),
    ),
  );
  expect(new Set(items.map((i) => i.page)).size).toBe(items.length);
  for (const item of items) expect(item.summary).not.toMatch(/undefined|NaN|%/);
});
test("Lifecycle distinguishes attempts, unique covered cases, saved steps and release state", () => {
  const w = previewWorkflow(
    [
      { id: 1, ...fields() },
      { id: 2, ...fields(), archived: true },
    ],
    [
      {
        id: 1,
        req: 1,
        key: "demo",
        title: "Demo",
        gate: "mandatory",
        expected: "OK",
      },
    ],
  ).read(undefined, {});
  w.state.catalog = {
    caseDetails: [
      { id: "1", notes: "Run" },
      { id: "2", notes: "Stale" },
    ],
  };
  w.state.attempts = ["manual", "manual", "csv", "junit"].map((source, i) => ({
    id: i + 1,
    case: 1,
    status: "fail",
    source,
    category: i === 1 ? "API Testing" : undefined,
    at: "",
    evidence: "Proof",
    samples: [],
  }));
  w.state.signoff = "Signed";
  const items = Object.fromEntries(
    lifecycle(w).flatMap((s) => s.items.map((i) => [i.page, i.summary])),
  );
  expect(items).toMatchObject({
    "Test Cases": "1/1 with steps",
    Coverage: "1/1 with evidence",
    "Manual Testing": "1 attempt",
    "Manual API": "1 attempt",
    Playwright: "1 attempt",
    JMeter: "1 attempt",
    "Release Decision": "Signed",
    Traceability: "1/1 mapped",
  });
});
