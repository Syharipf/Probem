import { expect, test } from "bun:test";
import {
  validateRow,
  characteristics,
  sectionFor,
} from "../src/features/planning/sections";
import { stages } from "../src/navigation";
test("Every planning destination has an editor", () => {
  const pages = stages
    .find((s) => s.name === "Planning")!
    .menus.flatMap(([name, , children]) => children ?? [name]);
  for (const page of pages)
    if (page !== "Scope & Objectives") expect(sectionFor(page)).toBeDefined();
});
test("Calendar boundaries and effort constraints", () => {
  const row = {
    title: "QA",
    owner: "Dev",
    hours: "1.5",
    start: "2028-02-29",
    due: "2028-02-29",
    status: "Planned",
  };
  expect(validateRow("schedule", row)).toBeUndefined();
  for (const due of ["2028-02-28", "2028-02-30"])
    expect(validateRow("schedule", { ...row, due })).toBeTruthy();
  expect(validateRow("resources", row)).toBeUndefined();
  for (const hours of ["-1", "0", "1e3", "100001", "Infinity"])
    expect(validateRow("resources", { ...row, hours })).toBeTruthy();
});
test("Decisions require evidence and measurable targets", () => {
  const row = {
    title: "Readiness",
    phase: "Entry",
    notes: "Checks",
    status: "Pending",
  };
  for (const status of ["Waived", "Met"]) {
    expect(validateRow("criteria", { ...row, status })).toBeTruthy();
    expect(
      validateRow("criteria", { ...row, status, evidence: "Report",
        ...(status === "Waived" ? { waiverReason: "Approved exception", waiverBy: "QA Lead", waiverUntil: "2099-12-31" } : {}) }),
    ).toBeUndefined();
  }
  const quality = {
    title: characteristics[0],
    decision: "Include",
    notes: "Critical flow",
  };
  expect(validateRow("quality", quality)).toBeTruthy();
  expect(
    validateRow("quality", { ...quality, measure: "100%" }),
  ).toBeUndefined();
  expect(
    validateRow("quality", {
      ...quality,
      decision: "Exclude",
      notes: "界".repeat(171),
    }),
  ).toBeTruthy();
});

test("Planning dropdowns reject custom values but retain legacy edits", () => {
  const row = { title: "Functional", level: "System", notes: "Core flow" };
  expect(validateRow("types", row)).toBeUndefined();
  for (const key of ["title", "level"]) {
    const legacy = { ...row, [key]: "Custom" };
    expect(validateRow("types", legacy)).toBeTruthy();
    expect(validateRow("types", { ...legacy, notes: "Updated" }, legacy)).toBeUndefined();
    expect(validateRow("types", { ...legacy, [key]: "Other" }, legacy)).toBeTruthy();
  }
  const tech = { title: "Custom", notes: "Check", basis: "R1", coverage: "100%" };
  expect(validateRow("techniques", tech)).toBeTruthy();
  expect(validateRow("techniques", tech, tech)).toBeUndefined();
  expect(validateRow("techniques", { ...tech, title: "Branch testing" })).toBeUndefined();
  expect(validateRow("criteria", { title: "Go", phase: "Entry", notes: "Pass", status: "Custom" })).toBeTruthy();
});
