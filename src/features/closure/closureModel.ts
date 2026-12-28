import type { Workspace } from "../../workspace";

export type ReleaseCondition = { action: string; owner: string; due: string };
export type ClosureSettings = {
  template: "" | "Custom" | "Hotfix" | "Major release";
  highPriorityMandatory: boolean;
  highRiskVerified: boolean;
  minAcCoverage: number | null;
  minPassRate: number | null;
  maxOpenCritical: number | null;
  requireProductApproval: boolean;
  requireRiskSignoff?: boolean;
  requireDualSignature?: boolean;
  retentionDays: number | null;
  conditions: ReleaseCondition[];
  rollback: string;
  postRelease: string;
};
export type ClosureApproval = {
  role: string; name: string; note: string; at: string; revision: number; decision: string;
};
export type ClosureCheck = {
  rule: string; status: "Met" | "Blocking" | "Conditional"; detail: string; target: string;
};
export type LessonDetail = {
  defectId: number | null; category: string; verification: string; carryForward: boolean;
};
export type ClosureEvent = {
  at: string; by: string; reason: string; revision: number;
  before: ClosureSettings; after: ClosureSettings;
};

export type ClosureState = {
  settings: ClosureSettings;
  approvals: ClosureApproval[];
  history: ClosureEvent[];
  lessons: Record<string, LessonDetail>;
};
export const defaultClosureSettings: ClosureSettings = {
  template: "", highPriorityMandatory: false, highRiskVerified: false, minAcCoverage: null,
  minPassRate: null, maxOpenCritical: null, requireProductApproval: false, retentionDays: null,
  conditions: [], rollback: "", postRelease: "",
};
export function closureData(s: Workspace["state"]) {
  return {
    settings: s.closure?.settings ?? defaultClosureSettings,
    approvals: s.activeClosureApprovals ?? [],
    approvalHistory: s.closure?.approvals ?? [],
    history: s.closure?.history ?? [],
    lessons: s.closure?.lessons ?? {},
    checks: s.closureChecks ?? [],
  };
}

export function lessonFollowUps(state: Workspace["state"]) {
  const details = closureData(state).lessons;
  return (state.catalog?.lessons ?? []).filter((row) => details[row.id]?.carryForward && row.status !== "Done");
}
