import type { Workspace } from "../workspace";
import { buildTrace } from "./requirements/trace";
import { urgent } from "./requirements/riskModel";
import { origin } from "./execution/origin";
import { sections, type PlanSection } from "./planning/sections";
import { schemas } from "./repository/catalog";
import type { EventRow } from "../workspace";

export function overviewMetrics(state: Workspace["state"]) {
  const rows = buildTrace({ ...state, items: state.requirements });
  const gaps = rows.filter(
    (r) => !r.cases.some((c) => c.attempts.some((a) => a.evidence.trim())),
  );
  const cases = rows.flatMap((r) => r.cases);
  const results = cases.map((c) => c.latest?.status ?? "unrun");
  const outcomes = [
    ["pass", "Passed"],
    ["fail", "Failed"],
    ["blocked", "Blocked"],
    ["skipped", "Skipped"],
    ["unknown", "Unknown"],
    ["unrun", "Not run"],
  ]
    .map(([id, label]) => ({
      id,
      label,
      count: results.filter((r) => r === id).length,
    }))
    .filter((o) => o.id !== "unknown" || o.count > 0);
  return {
    total: rows.length,
    gaps,
    planned: cases.length,
    outcomes,
    mapped: rows.filter((r) => r.cases.length).length,
    blockers: rows
      .flatMap((r) => r.requirement.clarifications ?? [])
      .filter((q) => q.blocking && q.status !== "Resolved").length,
    risks: rows.flatMap((r) => r.requirement.risks ?? []).filter(urgent).length,
    defects: state.defects.filter((d) => d.status !== "closed").length,
    failures: outcomes[1].count,
  };
}

type State = Workspace["state"];
export function localDay(date: Date) {
  return [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, "0"),
    String(date.getDate()).padStart(2, "0"),
  ].join("-");
}
export function executionTrend(s: State, days: number, now = new Date()) {
  const points = Array.from({ length: days }, (_, i) => {
    const date = new Date(
      now.getFullYear(),
      now.getMonth(),
      now.getDate() - days + 1 + i,
    );
    return { date, attempts: 0, defects: 0 };
  });
  const calendar = new Map(points.map((p) => [localDay(p.date), p]));
  for (const a of s.attempts) {
    const point = calendar.get(localDay(new Date(a.at)));
    if (point) point.attempts++;
  }
  let undated = 0;
  for (const d of s.defects) {
    if ((d.revision ?? s.revision) !== s.revision) continue;
    if (!d.createdAt || !Number.isFinite(Date.parse(d.createdAt))) {
      undated++;
      continue;
    }
    const point = calendar.get(localDay(new Date(d.createdAt)));
    if (point) point.defects++;
  }
  return { points, undated };
}
export function byTestType(s: State) {
  const counts = new Map<
    string,
    { page: string; pass: number; fail: number; other: number }
  >();
  for (const a of s.attempts) {
    const page = origin(a);
    const row = counts.get(page) ?? { page, pass: 0, fail: 0, other: 0 };
    row[a.status === "pass" || a.status === "fail" ? a.status : "other"]++;
    counts.set(page, row);
  }
  return Array.from(counts.values()).sort((a, b) =>
    a.page.localeCompare(b.page),
  );
}
export function planningProgress(s: State, today = localDay(new Date())) {
  const resources = s.planning?.resources ?? [];
  const hours = resources.reduce((sum, r) => sum + Number(r.hours), 0);
  const capacity =
    resources.length && resources.every((r) => r.capacity)
      ? resources.reduce((sum, r) => sum + Number(r.capacity), 0)
      : null;
  const schedule = s.planning?.schedule ?? [];
  const remaining = schedule
    .filter((r) => r.status !== "Done")
    .sort((a, b) => a.due.localeCompare(b.due));
  const lateDeliverables = (s.planning?.deliverables ?? []).filter(
    (r) => r.due && r.due < today && r.status !== "Accepted",
  ).length;
  const lateActions = (s.planning?.mitigation ?? []).filter(
    (r) => r.due && r.due < today && r.status !== "Done",
  ).length;
  const overdue = remaining.filter((r) => r.due < today).length;
  return {
    hours,
    capacity,
    remaining,
    overdue,
    lateDeliverables,
    lateActions,
    total: schedule.length,
    done: schedule.length - remaining.length,
    today,
  };
}
const activityLabels: Record<string, [string, string]> = {
  requirement: ["Requirement updated", "Details"],
  requirements_bulk: ["Requirements updated", "Details"],
  requirements_import: ["Requirements imported", "Details"],
  case: ["Test case created", "Test Cases"],
  scope: ["Scope saved", "Scope & Objectives"],
  plan: ["Plan saved", "Scope & Objectives"],
  approve: ["Baseline approved", "Quality Gates"],
  ready: ["Readiness confirmed", "Readiness"],
  invalidate: ["Readiness revoked", "Readiness"],
  import: ["Results imported", "Evidence"],
  defect: ["Defect logged", "Defects"],
  transition: ["Defect status updated", "Defects"],
  waive: ["Waiver approved", "Quality Gates"],
  sign: ["Release decision signed", "Release Decision"],
  revise: ["Revision started", "Quality Gates"],
  export: ["Report exported", "Reports"],
  snapshot: ["Snapshot saved", "Reports"],
  backup: ["Backup saved", "Archive"],
  restore: ["Backup restored", "Archive"],
  rejected: ["Action rejected", "Archive"],
  failed: ["Runner failed", "Archive"],
  http_test: ["HTTP result recorded", "Evidence"],
  start: ["Runner started", "Archive"],
};
export function activityTarget(event: EventRow): [string, string] {
  const { op, detail } = event;
  if (op === "manual")
    return ["Result recorded · " + (detail || "Manual Testing"), "Evidence"];
  const page =
    op === "planning"
      ? sections[detail as PlanSection]?.title
      : op === "catalog"
        ? Object.keys(schemas).find((k) => schemas[k].section === detail)
        : undefined;
  if (page) return [page + " updated", page];
  return (
    activityLabels[op] ?? [
      op === "planning"
        ? "Plan updated"
        : op === "catalog"
          ? "Project records updated"
          : op.replaceAll("_", " "),
      "Archive",
    ]
  );
}
