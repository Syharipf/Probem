import { describe, expect, test } from "bun:test";
import { attemptMatchesBuild, evaluatePlanningCriteria, planningExecutionSuspended } from "../src/features/planning/criteria";
import type { Workspace } from "../src/workspace";
import { previewWorkflow } from "../src/features/previewWorkflow";
import { fields } from "../src/features/requirements/model";
import { stageDocument } from "../src/features/stlcDocuments";

function state(criteria: Record<string, string>[]): Workspace["state"] {
  return {
    revision: 1, plan: "Regression", build: "v2", quality: {}, approved: true,
    ready: true, decision: "Go", signoff: "", requirements: [], cases: [], attempts: [],
    defects: [], waivers: [], metrics: { total: 2, mapped: 1, planned: 3, conclusive: 2, passes: 2, retries: 0 },
    planning: { criteria },
  };
}
describe("Planning criteria", () => {
  test("evaluates real coverage and expiry instead of trusting saved status", () => {
    const input = state([
      { title: "Coverage", phase: "Exit", status: "Met", metric: "Requirement coverage (%)", threshold: "100" },
      { title: "Execution", phase: "Exit", status: "Pending", metric: "Executed cases (%)", threshold: "50" },
      { title: "Review", phase: "Exit", status: "Waived", waiverBy: "Lead", waiverReason: "Approved risk", waiverUntil: "2026-12-31" },
    ]);
    expect(evaluatePlanningCriteria(input, new Date("2026-12-24")).map(c => c.status))
      .toEqual(["Not met", "Met", "Waived"]);
    expect(evaluatePlanningCriteria(input, new Date("2027-01-01"))[2].status).toBe("Pending");
  });
  test("an automatic active suspension cannot be overridden by resume status", () => {
    const input = state([
      { title: "Environment unavailable", phase: "Suspend", status: "Pending", metric: "Build readiness", operator: "At most", threshold: "0" },
      { title: "Restored", phase: "Resume", status: "Met" },
    ]);
    expect(planningExecutionSuspended(input)).toBe(false);
    input.ready = false;
    expect(planningExecutionSuspended(input)).toBe(true);
  });
  test("preview refuses suspended recording and excludes unknown and old target builds", async () => {
    const scope = { plan: "QA", build: "v1", objectives: "", included: "", excluded: "", assumptions: "", requirements: [1] };
    const preview = previewWorkflow([{ ...fields(), id: 1, title: "Login" }],
      [{ id: 1, req: 1, title: "Check", gate: "mandatory", key: "login", expected: "OK" }]);
    await preview.command("ready", { build: true, access: true, data: true, target: true, plugins: true });
    const result = { case: 1, status: "pass", evidence: "Observed", workspaceBuild: scope.build };
    const criteria = [{ title: "Down", phase: "Suspend", status: "Met" }];
    await expect(preview.command("manual", result, scope, { criteria })).rejects.toThrow("suspended");
    expect(preview.read(scope, {}).state.attempts).toHaveLength(0);
    await preview.command("manual", result, scope, {});
    const recorded = preview.read(scope, {}).state;
    expect(recorded.metrics.conclusive).toBe(1);
    expect(preview.read({ ...scope, build: "v2" }, {}).state.metrics.passes).toBe(0);
    expect(attemptMatchesBuild({ ...recorded.attempts[0], build: undefined }, "v1")).toBe(false);
    expect(attemptMatchesBuild({ ...recorded.attempts[0], build: undefined }, "")).toBe(true);
  });
  test("report exports the effective exit measurement and redacts waiver attribution", () => {
    const input: Workspace = {
      state: state([
        { title: "Coverage", phase: "Exit", status: "Met", metric: "Requirement coverage (%)", threshold: "100" },
        { title: "Review", phase: "Exit", status: "Waived", waiverBy: "Sensitive name", waiverReason: "Sensitive reason", waiverUntil: "2026-12-31" },
      ]),
      history: [], snapshots: [], draft: "", quality: [],
    };
    const document = stageDocument(input, "Test", "Planning", "outputs", true, "2026-12-24T00:00:00Z");
    const criteria = document.sections.find(section => section.name === "Entry & exit criteria")!.rows;
    expect(criteria[0].Status).toBe("Not met");
    expect(criteria[0].Actual).toBe(50);
    expect(criteria[1].Status).toBe("Waived");
    expect(JSON.stringify(document)).not.toContain("Sensitive");
  });
});
