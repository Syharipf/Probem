import type { Attempt, Case, Criterion } from "../../workspace";
import { isCaseReady, matchesCaseVersion } from "../caseTypes";

export function criterionResults(cases: Case[], attempts: Attempt[], build?: string) {
  const byCase = new Map<number,Attempt[]>();
  for (const attempt of attempts) {
    const found=byCase.get(attempt.case);
    if(found) found.push(attempt);
    else byCase.set(attempt.case,[attempt]);
  }
  const tests = new Map(cases.map((test) => [test.id, test]));
  return (criterion: Criterion) => {
    const ids = criterion.caseIds ?? [];
    let stale = false;
    const results = ids.map((id) => {
      const test = tests.get(id);
      if (!test) return undefined;
      const attempts = byCase.get(id) ?? [];
      const current = attempts.filter(a=>matchesCaseVersion(test,a)&&(!build||a.build===build));
      if (test.needsRetest || attempts.length && !current.length) stale = true;
      if (!isCaseReady(test) || test.needsRetest) return undefined;
      const variants = test.datasetIds?.length ? test.datasetIds : [undefined];
      const statuses = variants.map(id=>current.filter(a=>a.datasetId===id).at(-1)?.status);
      return statuses.includes("fail")?"fail":statuses.includes("blocked")?"blocked":statuses.every(s=>s==="pass")?"pass":undefined;
    });
    const status = results.includes("fail") ? "Failed"
      : results.includes("blocked") ? "Blocked"
      : results.length && results.every((result) => result === "pass") ? "Passed"
      : "Not tested";
    return { status, stale, linked: ids.length };
  };
}
