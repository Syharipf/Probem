import { origin } from "./execution/origin";
import { stages } from "../navigation";
import type { Workspace } from "../workspace";
import { characteristics } from "./planning/sections";
import { urgent, unresolved } from "./requirements/riskModel";

function count(n: number, noun: string) {
  return n + " " + noun + (n === 1 ? "" : "s");
}
function progress(rows: Record<string, string>[] = [], status: string) {
  return (
    rows.filter((r) => r.status === status).length +
    "/" +
    rows.length +
    " " +
    status.toLowerCase()
  );
}
export function lifecycle(w: Workspace) {
  const s = w.state,
    p = s.planning ?? {},
    c = s.catalog ?? {},
    m = s.metrics;
  const active = s.requirements.filter((r) => !r.archived);
  const risks = active.flatMap((r) => r.risks ?? []);
  const questions = active.flatMap((r) => r.clarifications ?? []);
  const pending = questions.filter((q) => q.status !== "Resolved");
  const scope = new Set(s.scope?.requirements);
  const steps = new Set(
    c.caseDetails?.filter((d) => d.notes?.trim()).map((d) => d.id),
  );
  const attempts = new Map<string, number>();
  const evidence = new Set<number>();
  for (const a of s.attempts) {
    const page = origin(a);
    if (page) attempts.set(page, (attempts.get(page) ?? 0) + 1);
    if (a.evidence.trim()) evidence.add(a.case);
  }
  const readiness = s.ready
    ? "Ready"
    : s.invalidated
      ? "Invalidated"
      : "Not ready";
  const signed = s.signoff.trim() ? "Signed" : "Unsigned";
  const mapping = m.mapped + "/" + m.total + " mapped";
  const summary: Record<string, string> = {
    Analysis: count(active.length, "requirement") + " · " + mapping,
    Planning: s.scope?.objectives?.trim()
      ? "Objectives set"
      : "Objectives missing",
    Development:
      count(s.cases.length, "case") +
      " · " +
      count(c.suites?.length ?? 0, "suite"),
    Environment:
      count(c.configuration?.length ?? 0, "environment") + " · " + readiness,
    Execution: m.conclusive + "/" + m.planned + " conclusive",
    Closure: s.decision + " · " + signed,
  };
  const detail: Record<string, string> = {
    Details:
      active.filter((r) => r.status === "Approved").length +
      "/" +
      active.length +
      " approved",
    "Acceptance Criteria":
      active.filter((r) => r.criteria?.length || r.acceptance?.trim()).length +
      "/" +
      active.length +
      " covered",
    Risks: count(risks.length, "risk"),
    Testability:
      active.filter(
        (r) => r.testability && Object.keys(r.testability.checks).length,
      ).length +
      "/" +
      active.length +
      " assessed",
    Clarifications:
      questions.filter((q) => q.status === "Resolved").length +
      "/" +
      questions.length +
      " resolved",
    "Risk Register":
      risks.filter(unresolved).length +
      " open · " +
      risks.filter(urgent).length +
      " high or critical",
    "Open Questions":
      pending.length +
      " unresolved · " +
      pending.filter((q) => q.blocking).length +
      " blocking",
    Traceability: mapping,
    "Scope & Objectives":
      active.filter((r) => scope.has(r.id)).length +
      "/" +
      active.length +
      " in scope",
    "Resources & Estimation":
      (p.resources ?? [])
        .reduce((n, r) => n + Number(r.hours), 0)
        .toLocaleString("en") + " h estimated",
    "Schedule & Milestones": progress(p.schedule, "Done"),
    Deliverables: progress(p.deliverables, "Accepted"),
    "Test Types": count(new Set(p.types?.map((r) => r.title)).size, "type"),
    "Test Techniques": count(p.techniques?.length ?? 0, "technique"),
    "Quality Characteristics":
      (p.quality?.length ?? 0) + "/" + characteristics.length + " reviewed",
    "Risk Mitigation": progress(p.mitigation, "Done"),
    "Entry & Exit Criteria": progress(p.criteria, "Met"),
    Scenarios: progress(c.scenarios, "Ready"),
    "Test Cases":
      s.cases.filter((test) => steps.has(String(test.id))).length +
      "/" +
      s.cases.length +
      " with steps",
    "Test Suites": count(c.suites?.length ?? 0, "suite"),
    "Test Data": progress(c.datasets, "Ready"),
    "Automation Scripts": count(c.scripts?.length ?? 0, "script"),
    Coverage:
      s.cases.filter((test) => evidence.has(test.id)).length +
      "/" +
      s.cases.length +
      " with evidence",
    Configuration: count(c.configuration?.length ?? 0, "environment"),
    Variables: count(c.variables?.length ?? 0, "variable"),
    Endpoints: count(c.endpoints?.length ?? 0, "endpoint"),
    Dependencies: progress(c.dependencies, "Available"),
    "Devices & Browsers": count(c.devices?.length ?? 0, "profile"),
    "Tools & Integrations": progress(c.tools, "Configured"),
    Readiness: readiness,
    "Project Scripts": "Local scripts",
    Defects:
      s.defects.filter((d) => d.status !== "closed").length + " unresolved",
    Evidence:
      s.attempts.filter((a) => a.evidence.trim()).length +
      "/" +
      s.attempts.length +
      " documented",
    "Metrics & Analytics": m.passes + "/" + m.conclusive + " conclusive passed",
    "Quality Gates": s.approved ? "Baseline approved" : "Awaiting approval",
    "Release Decision": signed,
    Reports: count(
      w.snapshots.filter((r) => r.op === "snapshot").length,
      "snapshot",
    ),
    "Lessons Learned": progress(c.lessons, "Done"),
    Archive: count(
      w.snapshots.filter((r) => r.op === "backup").length,
      "backup",
    ),
  };
  return stages.map(({ name, menus }) => ({
    stage: name,
    summary: summary[name],
    items: menus.flatMap(([menu, , children]) =>
      (children ?? [menu]).map((page) => ({
        page,
        summary: detail[page] ?? count(attempts.get(page) ?? 0, "attempt"),
      })),
    ),
  }));
}
