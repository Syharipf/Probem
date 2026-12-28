import type { Attempt, Workspace } from "../../workspace";
import type { PlanRow } from "./sections";

export type CriterionStatus = "Met" | "Not met" | "Pending" | "Waived";
type State = Workspace["state"];

export function attemptMatchesBuild(attempt: Attempt, build: string) {
  return !build || attempt.build === build;
}

function validWaiver(row: PlanRow, now: Date) {
  const until = row.waiverUntil;
  return !!row.waiverReason?.trim() && !!row.waiverBy?.trim() &&
    /^\d{4}-\d{2}-\d{2}$/.test(until ?? "") &&
    !Number.isNaN(Date.parse(until)) &&
    new Date(until).toISOString().slice(0, 10) === until &&
    until >= now.toISOString().slice(0, 10);
}

export function evaluatePlanningCriteria(state: State, now = new Date()) {
  const percent = (part: number, total: number) => total ? part / total * 100 : undefined;
  const values: Record<string, number | undefined> = {
    "Requirement coverage (%)": percent(state.metrics.mapped, state.metrics.total),
    "Executed cases (%)": percent(state.metrics.conclusive, state.metrics.planned),
    "Open critical defects": state.defects.filter((defect) => defect.severity === "Critical" && defect.status !== "closed").length,
    "Build readiness": state.ready ? 1 : 0,
  };
  return (state.planning?.criteria ?? []).map((row, index) => {
    const metric = row.metric?.trim() || "Manual";
    const actual = values[metric];
    const threshold = row.threshold?.trim() ? Number(row.threshold) : NaN;
    const atMost = row.operator === "At most" || (!row.operator && metric === "Open critical defects");
    const valid = validWaiver(row, now);
    let status: CriterionStatus = "Pending";
    if (row.status === "Waived" && valid) status = "Waived";
    else if (metric === "Manual") {
      if (row.status === "Met" || row.status === "Not met") status = row.status;
    } else if (actual !== undefined && Number.isFinite(threshold)) {
      status = (atMost ? actual <= threshold : actual >= threshold) ? "Met" : "Not met";
    }
    return {
      row, index, status, actual,
      automatic: metric !== "Manual",
      satisfied: status === "Met" || status === "Waived",
      invalidWaiver: row.status === "Waived" && !valid,
    };
  });
}

export function planningExecutionSuspended(state: State, now = new Date()) {
  const criteria = evaluatePlanningCriteria(state, now);
  const suspensions = criteria.filter(c => c.row.phase === "Suspend" && c.status === "Met");
  if (suspensions.some(c => c.automatic)) return true;
  const resume = criteria.filter(c => c.row.phase === "Resume");
  return suspensions.length > 0 && (!resume.length || resume.some(c => !c.satisfied));
}
