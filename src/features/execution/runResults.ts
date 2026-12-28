import type { Attempt, Case } from "../../workspace";
import { matchesCaseVersion } from "../caseTypes";

export type RunStep = {
  index: number;
  status: "pass" | "fail" | "blocked" | "skipped";
  note?: string;
};

export type Assignment = { caseId: number; tester?: string };
export type RunDraft = {
  caseId: number;
  caseVersion: number;
  datasetId?: string;
  steps: RunStep[];
  updatedAt: string;
  evidence?: string;
  status?: RunStep["status"];
  outcomeReason?: string;
  environmentId?: string;
  deviceId?: string;
  attachments?: string[];
};
export type TestRun = {
  id: string;
  title: string;
  build: string;
  revision: number;
  status: "Open" | "Paused" | "Completed";
  createdAt: string;
  completedAt?: string;
  retryOf?: string;
  assignments: Assignment[];
  drafts?: RunDraft[];
  summary?: { caseId: number; outcome: RunOutcome }[];
};

export type RunOutcome = "fail" | "blocked" | "skipped" | "pass" | "partial" | "not run";

export function outcomeForSteps(steps: RunStep[]) {
  return (["fail","blocked","skipped","pass"] as const).find(status =>
    steps.some(step => step.status === status));
}

export function getRunCases(run: TestRun, attempts: Attempt[], cases: Case[], historical = false) {
  const tests = new Map(cases.map(test => [test.id,test]));
  const summary = new Map(run.summary?.map(row => [row.caseId, row.outcome]));
  const attemptsByCase = new Map<number,Attempt[]>();
  for (const attempt of attempts) {
    if (attempt.runId !== run.id || attempt.build !== run.build) continue;
    const test = tests.get(attempt.case);
    if (!historical && test && !matchesCaseVersion(test,attempt)) continue;
    const group = attemptsByCase.get(attempt.case) ?? [];
    group.push(attempt);
    attemptsByCase.set(attempt.case,group);
  }
  return run.assignments.map(assignment => {
    const test = tests.get(assignment.caseId);
    const evidence = attemptsByCase.get(assignment.caseId) ?? [];
    const variants = test?.datasetIds?.length ? test.datasetIds : [undefined];
    const latest = new Map<string | undefined, Map<string, Attempt>>();
    for (const attempt of evidence) {
      const targets = latest.get(attempt.datasetId) ?? new Map();
      targets.set(JSON.stringify([attempt.environment?.id, attempt.deviceId]), attempt);
      latest.set(attempt.datasetId, targets);
    }
    const results = variants.flatMap(dataset => {
      const targets = latest.get(dataset);
      return targets ? [...targets.values()] : [undefined];
    });
    const known = results.filter(a => a !== undefined);
    const outcome: RunOutcome = known.some(a=>a.status==="fail") ? "fail"
      : known.some(a=>a.status==="blocked") ? "blocked"
      : (!known.length ? "not run"
        : known.length !== results.length ? "partial"
        : known.every(a=>a.status==="pass") ? "pass"
        : known.some(a=>a.status==="skipped") ? "skipped" : "partial");
    return { assignment,test,outcome: summary.get(assignment.caseId) ?? outcome,attempts:evidence,latest:results };
  });
}

type RunCase = ReturnType<typeof getRunCases>[number];

export function compareRuns(previous: RunCase[], current: RunCase[]) {
  const outcomes = new Map(previous.map(row => [row.assignment.caseId,row.outcome]));
  const issue = (outcome?: RunOutcome)=>outcome==="fail" || outcome==="blocked";
  return {
    newIssues: current.filter(row=>issue(row.outcome) && !issue(outcomes.get(row.assignment.caseId))),
    recovered: current.filter(row=>row.outcome==="pass" && issue(outcomes.get(row.assignment.caseId))),
    remaining: current.filter(row=>issue(row.outcome) && issue(outcomes.get(row.assignment.caseId))),
  };
}
