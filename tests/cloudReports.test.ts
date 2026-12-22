import { expect, test } from "bun:test";
import { cloudReports, isCloudReports } from "../src/features/cloudReports";
import { previewWorkflow } from "../src/features/previewWorkflow";
import { fields } from "../src/features/requirements/model";

test("shared reports opt into labels only and omit private project data", () => {
  const w = previewWorkflow(
    [
      {
        ...fields(),
        id: 1,
        title: "Member login",
        description: "hidden",
        attachments: ["hidden"],
      },
    ],
    [
      {
        id: 1,
        req: 1,
        key: "hidden",
        title: "/home/private/hidden",
        gate: "mandatory",
        expected: "hidden",
      },
    ],
  ).read(undefined, {});
  w.state.build = "hidden";
  w.state.catalog = {
    variables: [
      { id: "hidden", title: "hidden", value: "hidden", notes: "hidden" },
    ],
    scripts: [{ id: "hidden", title: "hidden", notes: "hidden" }],
  };
  w.state.attempts.push({
    id: 1,
    case: 1,
    status: "pass",
    evidence: "hidden",
    at: "hidden",
    source: "hidden",
    samples: [],
    category: "hidden",
  });
  const safe = cloudReports(w, "Checkout");
  expect(safe).toHaveLength(6);
  expect(JSON.stringify(safe)).not.toMatch(/Checkout|Member login|hidden/);
  const shared = cloudReports(w, "Checkout", false);
  expect(JSON.stringify(shared)).toContain("Member login");
  expect(JSON.stringify(shared)).not.toContain("hidden");
  expect(isCloudReports(JSON.parse(JSON.stringify(shared)))).toBe(true);
  expect(isCloudReports(shared.slice(1))).toBe(false);
  shared[0].sections[0].rows = [JSON.parse('{"Title":{"text":"unsafe"}}')];
  expect(isCloudReports(shared)).toBe(false);
});

test("shared overview keeps unresolved tests separate from passes and signed decisions", async () => {
  const { sharedSummary } = await import("../src/features/ProgressOverview");
  const w = previewWorkflow([], []).read(undefined, {});
  w.state.metrics = {
    total: 4,
    mapped: 3,
    planned: 6,
    conclusive: 3,
    passes: 2,
    retries: 1,
  };
  w.state.decision = "No-go";
  const docs = cloudReports(w, "Example");
  const summary = sharedSummary(docs)!;
  expect(summary.signed).toBe(false);
  expect(summary.decision).toBe("No-go");
  expect(summary.metrics.planned - summary.metrics.conclusive).toBe(3);
  expect(summary.metrics.conclusive - summary.metrics.passes).toBe(1);
  w.state.metrics.passes = 5;
  expect(sharedSummary(cloudReports(w, "Example"))).toBeNull();
});

test("published defect references support cloud work without exposing local evidence", () => {
  const w = previewWorkflow([], []).read(undefined, {});
  w.state.defects.push({
    id: 1,
    case: 1,
    attempt: 2,
    title: "Private summary",
    status: "open",
    attachments: ["private-file.png"],
    reproduction: "private instructions",
  });
  const reports = cloudReports(w, "Private project");
  const row = reports
    .find((d) => d.stage === "Execution")!
    .sections.find((s) => s.name === "Defects")!.rows[0];
  expect(row).toMatchObject({
    Defect: "DEF-001",
    Status: "open",
    Attempt: "A-002",
    Revision: w.state.revision,
  });
  expect(JSON.stringify(reports)).not.toMatch(/private/i);
});
