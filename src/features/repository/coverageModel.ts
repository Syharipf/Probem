import type { Attempt, Case, Criterion, Risk } from "../../workspace";
import { isCaseReady, matchesCaseVersion, releaseRole } from "../caseTypes";
import type { TraceData } from "../requirements/trace";

export type EvidenceMode = "all" | "manual" | "automatic";
export type CoverageSelection = {
  build: string;
  source: EvidenceMode;
  role: "all" | "mandatory" | "optional";
};

export type CoverageStatus =
  | "Unmapped" | "No criteria" | "Legacy criterion" | "Awaiting review"
  | "Needs retest" | "Not run" | "Incomplete" | "Passed" | "Failed" | "Blocked";
export type CoveredCase = { test: Case; attempts: Attempt[]; current?: Attempt; status: CoverageStatus };
type Relation<T> = { item: T; cases: CoveredCase[]; status: CoverageStatus };
const conclusion = new Map<string, CoverageStatus>([["pass", "Passed"], ["fail", "Failed"], ["blocked", "Blocked"]]);

export function matchesSource(attempt: Attempt, source: EvidenceMode) {
  return source === "all" || (attempt.source === "manual") === (source === "manual");
}

function caseResult(test: Case, attempts: Attempt[], selection: CoverageSelection): CoveredCase {
  const selected = attempts.filter((a) => (a.build ?? "") === selection.build && matchesSource(a, selection.source));
  const versioned = selected.filter(a=>matchesCaseVersion(test,a));
  const variants = test.datasetIds?.length ? test.datasetIds : [undefined];
  const latest = variants.map(dataset=>versioned.filter(a=>a.datasetId===dataset).at(-1));
  const last = versioned.at(-1);
  if (test.needsRetest || (!last && selected.length)) {
    return { test, attempts: selected, status: "Needs retest" };
  }
  if (!isCaseReady(test)) {
    return { test, attempts: selected, status: "Awaiting review" };
  }
  const status = latest.some(a=>a?.status==="fail") ? "Failed"
    : latest.some(a=>a?.status==="blocked") ? "Blocked"
    : latest.every(a=>a?.status==="pass") ? "Passed"
    : last ? conclusion.get(last.status)==="Passed" ? "Incomplete" : conclusion.get(last.status)??"Incomplete"
    : "Not run";
  return { test, attempts: selected, current: last, status };
}

function result(cases: CoveredCase[]): CoverageStatus {
  if (!cases.length) return "Unmapped";
  for (const status of ["Failed", "Blocked", "Needs retest", "Awaiting review"] as const) {
    if (cases.some((entry) => entry.status === status)) return status;
  }
  if (cases.every((entry) => entry.status === "Passed")) return "Passed";
  return cases.every((entry) => entry.status === "Not run") ? "Not run" : "Incomplete";
}

export function buildCoverage(data: TraceData, options: CoverageSelection) {
  const attempts = new Map<number, Attempt[]>();
  for (const attempt of data.attempts) {
    const entries = attempts.get(attempt.case) ?? [];
    entries.push(attempt);
    attempts.set(attempt.case, entries);
  }
  const byRequirement = new Map<number, CoveredCase[]>();
  for (const test of data.cases) {
    if (options.role !== "all" && releaseRole(test) !== options.role) continue;
    const entries = byRequirement.get(test.req) ?? [];
    entries.push(caseResult(test, attempts.get(test.id) ?? [], options));
    byRequirement.set(test.req, entries);
  }
  return data.items.filter((item) => !item.archived).map((requirement) => {
    const cases = byRequirement.get(requirement.id) ?? [];
    const criteria: Relation<Criterion>[] = (requirement.criteria ?? []).map((item) => {
      const linked = cases.filter((entry) => item.caseIds?.includes(entry.test.id));
      return { item, cases: linked, status: result(linked) };
    });
    const legacy = !!requirement.acceptance?.trim();
    const risks: Relation<Risk>[] = (requirement.risks ?? []).map((item) => {
      const linked = cases.filter((entry) => item.caseIds?.includes(entry.test.id));
      return { item, cases: linked, status: result(linked) };
    });
    const outcome = result(cases);
    const complete = !legacy && criteria.length > 0 && criteria.every((entry) => entry.status === "Passed");
    const status: CoverageStatus = outcome === "Passed" && !complete
      ? legacy ? "Legacy criterion" : criteria.length ? "Incomplete" : "No criteria"
      : outcome;
    return { requirement, cases, criteria, legacy, risks, status };
  });
}

export type CoverageRow = ReturnType<typeof buildCoverage>[number];

export function coverageTotals(rows: CoverageRow[]) {
  const cases = rows.flatMap((row) => row.cases);
  const criteria = rows.flatMap((row) => row.criteria);
  const risks = rows.flatMap((row) => row.risks);
  return {
    requirements: rows.length,
    approvedCoverage: rows.filter((row) => row.status === "Passed").length,
    mappedRequirements: rows.filter((row) => row.cases.length > 0).length,
    cases: cases.length,
    attempted: cases.filter((entry) => entry.current).length,
    manual: cases.filter((entry) => entry.current && entry.attempts.some((attempt) => attempt.source === "manual" && matchesCaseVersion(entry.test, attempt))).length,
    automatic: cases.filter((entry) => entry.current && entry.attempts.some((attempt) => attempt.source !== "manual" && matchesCaseVersion(entry.test, attempt))).length,
    criteria: criteria.length + rows.filter((row) => row.legacy).length,
    mappedCriteria: criteria.filter((entry) => entry.cases.length > 0).length,
    passedCriteria: criteria.filter((entry) => entry.status === "Passed").length,
    risks: risks.length,
    testedRisks: risks.filter((entry) => entry.status === "Passed").length,
  };
}
