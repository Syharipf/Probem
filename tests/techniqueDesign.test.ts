import { expect, test } from "bun:test";
import { emptyTechniqueDesign, numericTechniqueCases, ruleTechniqueCases, mergeTechniqueDrafts, readTechniqueDesign, techniqueCaseKey, techniqueProgress } from "../src/features/planning/techniqueDesign";
import { temporaryStore } from "../src/features/requirements/store";
import { fields } from "../src/features/requirements/model";

test("boundary values retain decimal precision and check both sides of inclusive limits", () => {
  const design = { ...emptyTechniqueDesign(), min: "0.2", max: "0.4", step: "0.1" };
  const cases = numericTechniqueCases(design);
  expect(cases.map(c => c.steps)).toEqual(["Enter 0.1 and submit.", "Enter 0.2 and submit.", "Enter 0.3 and submit.", "Enter 0.4 and submit.", "Enter 0.5 and submit."]);
  expect(cases.map(c => c.expected)).toEqual(["Input is rejected", "Input is accepted", "Input is accepted", "Input is accepted", "Input is rejected"]);
  expect(() => numericTechniqueCases({ ...design, step: "0" })).toThrow();
  expect(() => numericTechniqueCases({ ...design, min: "0.5" })).toThrow();
  expect(numericTechniqueCases(design, true)).toHaveLength(3);
});

test("decision and state models generate reviewable cases with stable draft links", () => {
  const design = { ...emptyTechniqueDesign(), rules: [{ id: "r1", a: "Draft", b: "Approve", c: "Approved", d: "Record the decision" }] };
  const cases = ruleTechniqueCases("State transition testing", design);
  expect(cases[0].preconditions).toBe("Initial state: Draft");
  expect(cases[0].expected).toBe("State becomes Approved. Record the decision");
  expect(ruleTechniqueCases("Decision table testing", design)[0].steps).toBe("Approve");
  expect(ruleTechniqueCases("Equivalence partitioning", design)[0].expected).toBe("Approved");
  const drafts = mergeTechniqueDrafts([], cases);
  expect(mergeTechniqueDrafts(drafts, cases)).toEqual(drafts);
  const serialized = JSON.stringify({ ...design, drafts });
  expect(readTechniqueDesign(serialized)?.drafts).toEqual(drafts);
  expect(readTechniqueDesign("{" )).toBeUndefined();
  const row = { techniqueDesign: serialized, techniqueRequirement: "2", targetCount: "3" };
  const test = { id: 1, req: 2, key: techniqueCaseKey(drafts[0].id), title: "Case", expected: "Approved", gate: "optional" };
  const attempt = { id: 1, case: 1, status: "pass", build: "A", evidence: "ok", samples: [], at: "2026-12-24", source: "manual" };
  expect(techniqueProgress(row, [test], [attempt], "A")).toEqual({ planned: 1, linked: 1, executed: 1, target: 3 });
  expect(techniqueProgress(row, [test], [attempt], "B").executed).toBe(0);
  expect(techniqueProgress(row, [{ ...test, needsRetest: true }], [attempt], "A").executed).toBe(0);
});

test("saved technique drafts create linked cases through the normal temporary workspace", async () => {
  const store = temporaryStore();
  const req = await store.save({ ...fields(), title: "Range limits" });
  const design = { ...emptyTechniqueDesign(), min: "10", max: "20", step: "1" };
  const drafts = mergeTechniqueDrafts([], numericTechniqueCases(design));
  const row = { title: "Boundary value analysis", basis: "REQ-001", notes: "Check the limits", coverage: "All boundaries", targetCount: "6", techniqueRequirement: String(req), techniqueDesign: JSON.stringify({ ...design, drafts }) };
  await store.savePlanning("techniques", [row]);
  const saved = (await store.read()).planning!.techniques![0];
  const draft = readTechniqueDesign(saved.techniqueDesign)!.drafts[0];
  await store.command("case", {
    req, key: techniqueCaseKey(draft.id), title: draft.title,
    expected: draft.expected, gate: "optional", steps: draft.steps, preconditions: draft.preconditions,
  });
  const data = await store.read();
  expect(techniqueProgress(saved, data.cases, data.attempts)).toEqual({ planned: 6, linked: 1, executed: 0, target: 6 });
  expect(data.workspace.state.catalog?.caseDetails?.[0].notes).toBe(draft.steps);
});
