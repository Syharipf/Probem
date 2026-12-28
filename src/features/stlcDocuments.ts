import { numberedSteps } from "./repository/steps";
import type { Workspace } from "../workspace";
import { schemas } from "./repository/catalog";
import { attemptMatchesBuild, evaluatePlanningCriteria } from "./planning/criteria";

type Side = "inputs" | "outputs";
type Row = Record<string, string | number | boolean | undefined>;
const requirements = [
  "Requirements",
  "Acceptance criteria",
  "Risk register",
  "Clarifications",
  "Testability",
];
const analysis = [...requirements, "Traceability", "Automation feasibility"];
const planning = [
  "Scope & objectives",
  "Resources & estimation",
  "Schedule & milestones",
  "Deliverables",
  "Test types",
  "Test techniques",
  "Quality characteristics",
  "Risk mitigation",
  "Entry & exit criteria",
];
const development = [
  "Scenarios",
  "Test cases",
  "Test suites",
  "Test data",
  "Automation scripts",
  "Traceability",
];
const environment = [
  "Configuration",
  "Variables",
  "Endpoints",
  "Dependencies",
  "Devices & browsers",
  "Project Tools",
  "Readiness",
];
const execution = ["Attempts & evidence", "Defects", "Execution metrics"];
const documents: Record<string, Record<Side, string[]>> = {
  Analysis: {
    inputs: ["Requirement sources", "Acceptance criteria"],
    outputs: analysis,
  },
  Planning: { inputs: analysis, outputs: planning },
  Development: { inputs: [...analysis, ...planning], outputs: development },
  Environment: {
    inputs: [
      "Scope & objectives",
      "Schedule & milestones",
      "Test types",
      "Entry & exit criteria",
      "Test cases",
      "Test data",
      "Automation scripts",
    ],
    outputs: environment,
  },
  Execution: {
    inputs: [...planning, ...development, ...environment],
    outputs: execution,
  },
  Closure: {
    inputs: [
      "Scope & objectives",
      "Deliverables",
      "Quality characteristics",
      "Entry & exit criteria",
      "Traceability",
      "Test cases",
      "Readiness",
      ...execution,
    ],
    outputs: [
      "Execution metrics",
      "Risk register",
      "Defects",
      "Entry & exit criteria",
      "Quality gates",
      "Latency waivers",
      "Release decision",
      "Lessons learned",
      "Snapshot index",
    ],
  },
};
export function documentSections(stage: string, side: Side): string[] {
  if (!Object.hasOwn(documents, stage)) throw new Error("Unknown STLC stage");
  return [
    side === "inputs" ? "Entry criteria" : "Exit criteria & deliverables",
    ...documents[stage][side],
  ];
}
const id = (prefix: string, value: number | string) =>
  prefix + "-" + String(value).padStart(3, "0");
const req = (value: number | string) => id("REQ", value);
const tc = (value: number | string) => id("TC", value);
export function stageDocument(
  w: Workspace,
  project: string,
  stage: string,
  side: Side,

  redacted = true,
  generatedAt = new Date().toISOString(),
) {
  const names = documentSections(stage, side);
  const text = (v?: string) => (v && redacted ? "[redacted]" : v);
  const s = w.state,
    p = s.planning ?? {},
    catalog = s.catalog ?? {},
    scope = s.scope;
  const active = s.requirements.filter((r) => !r.archived);
  const steps = new Map((catalog.caseDetails ?? []).map((d) => [d.id, d]));
  const latest = new Map(s.attempts.map((a) => [a.case, a]));
  const cases = new Map(s.cases.map((c) => [c.id, c]));
  const linked = new Map<number, string[]>();
  for (const c of s.cases) {
    const ids = linked.get(c.req) ?? [];
    ids.push(tc(c.id));
    linked.set(c.req, ids);
  }
  const trace = (key: number) => ({
    Case: tc(key),
    Requirement: cases.has(key) ? req(cases.get(key)!.req) : undefined,
  });
  const planRows = (rows: Record<string, string>[] = []) =>
    rows.map((r, i) => ({
      Item: i + 1,
      Title: text(r.title),
      Owner: text(r.owner),
      Status: r.status,
      Start: r.start,
      Due: r.due,
      "Original start": r.originalStart,
      "Original due": r.originalDue,
      "Schedule change": text(r.shiftReason),
      Hours: r.hours,
      Capacity: r.capacity,
      "Allocation week": r.week,
      "Weekly capacity": r.weeklyCapacity,
      "Actual hours": r.actualHours,
      "Retest reserve": r.retestHours,
      "Regression reserve": r.regressionHours,
      "Planned effort": r.effortHours,
      Level: text(r.level),
      "Document version": r.documentVersion,
      "Accepted at": r.acceptedAt,
      "Revision notes": text(r.revisionNotes),
      Tools: text(r.tools),
      Basis: text(r.basis),
      Coverage: text(r.coverage),
      "Target cases": r.targetCount,
      Decision: r.decision,
      Measure: text(r.measure),
      Metric: r.metric,
      Threshold: r.threshold,
      Phase: r.phase,
      Risk: r.risk?.replace(
        /^(\d+):(\d+)$/,
        (_, a, b) => req(a) + " / " + id("R", b),
      ),
      Notes: text(r.notes),
      "Blocker reason": text(r.blockedReason),
      Evidence: text(r.evidence),
    }));
  const metrics = s.metrics;
  const sections: Record<string, () => Row[]> = {
    "Entry criteria": () => stageChecks(w, stage, "inputs"),
    "Exit criteria & deliverables": () => stageChecks(w, stage, "outputs"),
    "Automation feasibility": () =>
      active.map((r) => ({
        Requirement: req(r.id),
        Cases: linked.get(r.id)?.length ?? 0,
        Assessment: r.testability ? "Recorded" : "Missing",
        Feasibility: "Review required",
      })),
    "Requirement sources": () =>
      active.map((r) => ({
        Requirement: req(r.id),
        Title: text(r.title),
        Source: text(r.source),
        Type: text(r.sourceType),
        Description: text(r.description),
        Created: r.createdAt,
      })),
    Requirements: () =>
      active.map((r) => ({
        Requirement: req(r.id),
        Title: text(r.title),
        Description: text(r.description),
        Kind: r.kind,
        Status: r.status,
        Priority: r.priority,
        Dependencies: r.dependencies.map(req).join(", "),
        Updated: r.updatedAt,
      })),
    "Acceptance criteria": () =>
      active.flatMap((r) => [
        ...(r.criteria ?? []).map((a) => ({
          Criterion: req(r.id) + " / " + id("AC", a.id),
          Format: a.format,
          Text: text(a.text),
          Given: text(a.given),
          When: text(a.when),
          Then: text(a.then),
        })),
        ...(r.acceptance
          ? [{ Requirement: req(r.id), Legacy: text(r.acceptance) }]
          : []),
      ]),
    "Risk register": () =>
      active.flatMap((r) => [
        ...(r.risks ?? []).map((a) => ({
          Risk: req(r.id) + " / " + id("R", a.id),
          Title: text(a.title),
          Description: text(a.description),
          Likelihood: a.likelihood,
          Impact: a.impact,
          Status: a.status,
          Mitigation: text(a.mitigation),
        })),
        ...(r.risk ? [{ Requirement: req(r.id), Legacy: text(r.risk) }] : []),
      ]),
    Clarifications: () =>
      active.flatMap((r) => [
        ...(r.clarifications ?? []).map((q) => ({
          Question: req(r.id) + " / " + id("Q", q.id),
          Text: text(q.question),
          Answer: text(q.answer),
          Status: q.status,
          Blocking: q.blocking,
          Updated: q.updatedAt,
        })),
        ...(r.questions
          ? [{ Requirement: req(r.id), Legacy: text(r.questions) }]
          : []),
      ]),
    Testability: () =>
      active.flatMap((r) =>
        r.testability
          ? [
              {
                Requirement: req(r.id),
                ...r.testability.checks,
                Notes: text(r.testability.notes),
              },
            ]
          : [],
      ),
    Traceability: () =>
      active.map((r) => ({
        Requirement: req(r.id),
        Title: text(r.title),
        Cases: linked.get(r.id)?.join(", ") ?? "Unmapped",
      })),
    "Scope & objectives": () => [
      ...(scope?.objectives || s.plan || s.build
        ? [
            {
              Record: "Test plan",
              Plan: text(s.plan),
              Build: text(s.build),
              Objectives: text(scope?.objectives),
              Included: text(scope?.included),
              Excluded: text(scope?.excluded),
              Assumptions: text(scope?.assumptions),
              Requirements: scope?.requirements.map(req).join(", "),
            },
          ]
        : []),
      ...(scope?.objectiveMeasures ?? []).map((row) => ({
        Record: "Measurable objective",
        Objective: text(row.objective),
        Measure: text(row.measure),
        "Exit criterion": text(p.criteria?.find((criterion) => criterion.phase === "Exit" &&
          (criterion.id === row.exitCriterion || "title:" + criterion.title === row.exitCriterion))?.title ?? row.exitCriterion),
      })),
      ...(scope?.exclusions ?? []).map((row) => ({
        Record: "Exclusion",
        Item: text(row.item),
        Reason: text(row.reason),
      })),
      ...(scope?.assumptionReviews ?? []).map((row) => ({
        Record: "Assumption",
        Assumption: text(row.assumption),
        Status: row.status,
        Evidence: text(row.evidence),
      })),
    ],
    "Resources & estimation": () => planRows(p.resources),
    "Schedule & milestones": () => planRows(p.schedule),
    Deliverables: () => planRows(p.deliverables),
    "Test types": () => planRows(p.types),
    "Test techniques": () => planRows(p.techniques),
    "Quality characteristics": () => [
      ...planRows(p.quality),
      ...Object.entries(s.quality)
        .filter(([name]) => !p.quality?.some((row) => row.title === name))
        .map(([name, reason]) => ({
          Characteristic: text(name),
          Decision: reason ? "Exclude" : "Include",
          Reason: text(reason),
        })),
    ],
    "Risk mitigation": () => planRows(p.mitigation),
    "Entry & exit criteria": () => evaluatePlanningCriteria(s, new Date(generatedAt)).map((c) => ({
      Item: c.index + 1,
      Title: text(c.row.title),
      Phase: c.row.phase,
      Owner: text(c.row.owner),
      Status: c.status,
      "Recorded status": c.row.status,
      "Verification rule": text(c.row.notes),
      Metric: c.row.metric,
      Operator: c.row.operator,
      Threshold: c.row.threshold,
      Actual: c.actual === undefined ? undefined : Number(c.actual.toFixed(3)),
      Evidence: text(c.row.evidence),
      "Waiver reason": text(c.row.waiverReason),
      "Waiver approver": text(c.row.waiverBy),
      "Waiver expires": c.row.waiverUntil,
      "Invalid waiver": c.invalidWaiver || undefined,
    })),
    "Test cases": () =>
      s.cases.map((c) => ({
        ...trace(c.id),
        Title: text(c.title),
        "Release role": releaseRole(c),
        "Test type": isPerformance(c) ? "Performance" : "Functional",
        Version: c.version ?? 1,
        Review: c.review ?? "Ready",
        Preconditions: text(c.preconditions ?? steps.get(String(c.id))?.value),
        Steps: text(numberedSteps(c.steps ?? steps.get(String(c.id))?.notes ?? "")),
        Expected: text(c.expected),
      })),
    Readiness: () => [
      {
        Record: "Environment",
        Ready: s.ready,
        "Baseline approved": s.approved,
        "Baseline approved at": s.approvedAt,
        Invalidation: text(s.invalidated),
      },
    ],
    "Attempts & evidence": () =>
      s.attempts.map((a) => ({
        Attempt: id("A", a.id),
        ...trace(a.case),
        Source: a.source,
        Category: a.category,
        Status: a.status,
        Build: text(a.build) || "Unknown",
        "Target build result": attemptMatchesBuild(a, s.build),
        At: a.at,
        RetryOf: a.retryOf ? id("A", a.retryOf) : undefined,
        Evidence: a.k6 ? undefined : text(a.evidence),
        Samples: a.k6 ? undefined : a.samples.length,
        "HTTP requests": a.k6?.requests,
        "p95 (ms)": a.k6?.p95Ms,
        "Failure rate": a.k6?.failureRate,
        "Checks and thresholds passed": a.k6?.thresholdsPassed,
      })),
    Defects: () =>
      s.defects.map((d) => ({
        Defect: id("DEF", d.id),
        ...trace(d.case),
        Revision: d.revision ?? s.revision,
        Attempt: id("A", d.attempt),
        Title: text(d.title),
        Status: d.status,
        Owner: text(d.owner),
        Severity: d.severity,
        Created: d.createdAt,
        Retest: d.retest ? id("A", d.retest) : undefined,
      })),
    "Execution metrics": () => [
      {
        Record: "Current revision",
        Requirements: metrics.total,
        Mapped: metrics.mapped,
        Cases: metrics.planned,
        Conclusive: metrics.conclusive,
        Passed: metrics.passes,
        Retries: metrics.retries,
      },
    ],
    "Quality gates": () =>
      s.cases.map((c) => {
        const attempt = latest.get(c.id);
        return {
          ...trace(c.id), Gate: c.gate,
          Latest: c.needsRetest ? "Needs retest" :
            attempt && !attemptMatchesBuild(attempt, s.build) ? attempt.build ? "Other build" : "Unknown build" :
            attempt?.status ?? "Not run",
        };
      }),
    "Latency waivers": () =>
      s.waivers.map((a) => ({
        Attempt: id("A", a.attempt),
        ...trace(a.case),
        Expires: a.expires,
        Reason: text(a.reason),
      })),
    "Release decision": () => [
      {
        Record: "Release",
        Decision: s.decision,
        "Baseline approved": s.approved,
        Ready: s.ready,
        Signed: !!s.signoff,
        Signoff: text(s.signoff),
      },
    ],
    "Snapshot index": () =>
      w.snapshots.map((x) => ({ Record: x.id, Kind: x.op, Created: x.at })),
  };
  for (const [name, schema] of Object.entries(schemas)) {
    if (schema.section === "caseDetails") continue;
    const key = name.charAt(0) + name.slice(1).toLowerCase();
    const rows = () =>
      (catalog[schema.section] ?? []).map((r) => {
        const base: Row = {
          Record: r.id,
          Title: text(r.title),
          Environment: r.environment,
          Status: r.status,
        };
        if (schema.section === "variables") return base;
        return {
          ...base,
          Requirement: r.req ? req(r.req) : undefined,
          Cases: r.cases?.split(",").map(tc).join(", "),
          Owner: text(r.owner),
          Notes: text(r.notes),
          Value: schema.section === "endpoints" ? undefined : text(r.value),
        };
      });
    sections[key] = rows;
    sections[name] = rows;
  }
  const records = names.map((name) => ({
    name,
    rows: sections[name]().map((row) =>
      Object.fromEntries(
        Object.entries(row).filter(
          ([, value]) => value !== undefined && value !== "",
        ),
      ),
    ),
  }));
  const metadata = {
    project: text(project),
    stage,
    side,
    revision: s.revision,
    generatedAt,
    build: text(s.build),
    version: s.version,
    redacted,
  };
  return { ...metadata, sections: records };
}

export type StageDocument = ReturnType<typeof stageDocument>;

export function stageChecks(w: Workspace, stage: string, side: Side) {
  const s = w.state;
  const requirements = s.requirements.filter((r) => !r.archived);
  const executed = new Set(
    [...new Map(s.attempts.map(a => [a.case, a])).values()]
      .filter((a) => ["pass", "fail"].includes(a.status) && attemptMatchesBuild(a, s.build)
        && !s.cases.find(c => c.id === a.case)?.needsRetest)
      .map((a) => a.case),
  );
  const checks: Row[] = [];
  function check(Criterion: string, Evidence = "Manual review required") {
    checks.push({ Criterion, Evidence });
  }
  const basis = () => check("Requirements", requirements.length + " active");
  const matrix = () =>
    check(
      "Traceability matrix",
      s.metrics.mapped + " of " + s.metrics.total + " requirements mapped",
    );
  const plan = () =>
    check(
      "Test plan",
      s.plan ? "Recorded · verify approval" : "Missing plan summary",
    );
  const cases = () =>
    check("Test cases", s.cases.length + " recorded · verify approval");
  const ready = () =>
    check("Environment readiness", s.ready ? "Marked ready" : "Not confirmed");
  const results = () => {
    check(
      "Execution coverage",
      s.cases.length
        ? s.cases.filter((c) => executed.has(c.id)).length +
            " of " +
            s.cases.length +
            " with a pass or fail result"
        : "No test cases recorded",
    );
    check(
      "Defect follow-up",
      s.defects.length
        ? s.defects.filter((d) => d.status !== "closed").length +
            " of " +
            s.defects.length +
            " unresolved"
        : "No defects recorded",
    );
  };
  switch (stage + "/" + side) {
    case "Analysis/inputs":
      basis();
      check(
        "Acceptance criteria",
        requirements.filter((r) => r.criteria?.length || r.acceptance).length +
          " / " +
          requirements.length +
          " requirements",
      );
      break;
    case "Analysis/outputs":
      matrix();
      check("Traceability matrix sign-off");
      check("Automation feasibility assessment");
      break;
    case "Planning/inputs":
      basis();
      matrix();
      check("Automation feasibility review");
      break;
    case "Planning/outputs":
      plan();
      check(
        "Effort estimates",
        "Resource entries: " +
          (s.planning?.resources?.length ?? 0) +
          " · verify estimates",
      );
      break;
    case "Development/inputs":
      basis();
      matrix();
      plan();
      break;
    case "Development/outputs":
      cases();
      check("Script approval");
      check(
        "Test data",
        "Ready datasets: " +
          (s.catalog?.datasets ?? []).filter((d) => d.status === "Ready")
            .length,
      );
      break;
    case "Environment/inputs":
      check("System design and architecture");
      check("Environment setup plan");
      break;
    case "Environment/outputs":
      ready();
      check("Smoke tests passed on target build");
      break;
    case "Execution/inputs":
      matrix();
      plan();
      cases();
      ready();
      break;
    case "Execution/outputs":
    case "Closure/inputs":
      results();
      break;
    case "Closure/outputs":
      check("Closure report approval");
      check("Test metrics", "Recorded attempts: " + s.attempts.length);
      break;
  }
  return checks;
}
import { isPerformance, releaseRole } from "./caseTypes";
