import type { Attempt, Case, Requirement, Workspace } from "../../workspace";
import { questionsByRequirement, type QuestionRow } from "./questionLinks";

export type TraceData = Pick<
  Workspace["state"],
  "revision" | "cases" | "attempts" | "defects"
> & {
  items: Requirement[];
  build?: string;
};

export type TraceSnapshot = TraceData & { at: string; build: string };

export type TraceRow = {
  requirement: Requirement;
  dependencies: Requirement[];
  dependents: Requirement[];
  questions: QuestionRow[];
  cases: {
    test: Case;
    attempts: Attempt[];
    latest?: Attempt;
    pendingVariants?: boolean;
    buildStatus?: "current" | "old" | "unknown";
    defects: TraceData["defects"];
  }[];
  result:
    "Unmapped" | "Not run" | "Failed" | "Blocked" | "Passed" | "Incomplete";
};

function resultOf(cases: TraceRow["cases"]): TraceRow["result"] {
  if (!cases.length) return "Unmapped";
  if (cases.some((c) => c.latest?.status === "fail")) return "Failed";
  if (cases.some((c) => c.latest?.status === "blocked")) return "Blocked";
  if (cases.some((c) => c.test.needsRetest || c.pendingVariants || !isCaseReady(c.test) || c.buildStatus === "old" || c.buildStatus === "unknown")) return "Incomplete";
  if (!cases.some((c) => c.latest)) return "Not run";
  return cases.every((c) => c.latest?.status === "pass")
    ? "Passed"
    : "Incomplete";
}

function append<T>(index: Map<number, T[]>, key: number, value: T) {
  const rows = index.get(key);
  if (rows) rows.push(value);
  else index.set(key, [value]);
}

export function buildTrace(data: TraceData): TraceRow[] {
  const active = data.items.filter((r) => !r.archived);
  const questions = questionsByRequirement(data.items);
  const byId = new Map(data.items.map((r) => [r.id, r]));
  const dependents = new Map<number, Requirement[]>();
  for (const item of active) {
    for (const id of item.dependencies ?? []) append(dependents, id, item);
  }

  const attempts = new Map<number, Attempt[]>();
  for (const attempt of data.attempts) append(attempts, attempt.case, attempt);
  const defects = new Map<number, TraceData["defects"]>();
  for (const defect of data.defects) {
    // A revision stamps carried defects before restarting attempt IDs.
    if ((defect.revision ?? data.revision) === data.revision)
      append(defects, defect.case, defect);
  }
  const mapped = new Map<number, TraceRow["cases"]>();
  for (const test of data.cases) {
    const history = attempts.get(test.id) ?? [];
    const last = history.at(-1);
    const buildStatus = last && data.build
      ? !last.build ? "unknown" : last.build === data.build ? "current" : "old"
      : undefined;
    const current = history.filter(a=>matchesCaseVersion(test,a) && (!data.build || a.build===data.build));
    const variants = test.datasetIds?.length ? test.datasetIds : [undefined];
    const evidence = variants.map(dataset=>current.filter(a=>a.datasetId===dataset).at(-1));
    const latest = evidence.find(a=>a?.status==="fail") ?? evidence.find(a=>a?.status==="blocked") ?? evidence.find(a=>a);
    append(mapped, test.req, {
      test,
      attempts: history,
      latest: test.needsRetest || !isCaseReady(test) ? undefined : latest,
      pendingVariants: !!latest && evidence.some(a=>a?.status!=="pass") && latest.status==="pass",
      buildStatus,
      defects: defects.get(test.id) ?? [],
    });
  }
  return active.map((requirement) => {
    const cases = mapped.get(requirement.id) ?? [];
    const result = resultOf(cases);
    const missingCriteria = requirement.criteria?.some(ac=>!cases.some(entry=>ac.caseIds?.includes(entry.test.id) && entry.latest?.status==="pass" && !entry.pendingVariants));
    return {
      requirement,
      questions: (questions.get(requirement.id) ?? []).filter(({ q }) => q.status !== "Resolved"),
      dependencies: (requirement.dependencies ?? []).flatMap(
        (id) => byId.get(id) ?? [],
      ),
      dependents: dependents.get(requirement.id) ?? [],
      cases,
      result: result==="Passed" && (missingCriteria || requirement.acceptance?.trim()) ? "Incomplete" : result,
    };
  });
}
import { isCaseReady, matchesCaseVersion } from "../caseTypes";
