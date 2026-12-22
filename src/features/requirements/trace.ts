import type { Attempt, Case, Requirement, Workspace } from "../../workspace";

export type TraceData = Pick<
  Workspace["state"],
  "revision" | "cases" | "attempts" | "defects"
> & {
  items: Requirement[];
};

export type TraceRow = {
  requirement: Requirement;
  dependencies: Requirement[];
  dependents: Requirement[];
  cases: {
    test: Case;
    attempts: Attempt[];
    latest?: Attempt;
    defects: TraceData["defects"];
  }[];
  result:
    "Unmapped" | "Not run" | "Failed" | "Blocked" | "Passed" | "Incomplete";
};

function resultOf(cases: TraceRow["cases"]): TraceRow["result"] {
  if (!cases.length) return "Unmapped";
  if (!cases.some((c) => c.latest)) return "Not run";
  if (cases.some((c) => c.latest?.status === "fail")) return "Failed";
  if (cases.some((c) => c.latest?.status === "blocked")) return "Blocked";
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
    append(mapped, test.req, {
      test,
      attempts: history,
      latest: history.at(-1),
      defects: defects.get(test.id) ?? [],
    });
  }
  return active.map((requirement) => {
    const cases = mapped.get(requirement.id) ?? [];
    return {
      requirement,
      dependencies: (requirement.dependencies ?? []).flatMap(
        (id) => byId.get(id) ?? [],
      ),
      dependents: dependents.get(requirement.id) ?? [],
      cases,
      result: resultOf(cases),
    };
  });
}
