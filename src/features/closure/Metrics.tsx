import { useEffect, useState } from "react";
import type { Attempt, Case, Workspace } from "../../workspace";
import { isCaseReady, matchesCaseVersion } from "../caseTypes";
import type { StageProps } from "../stage";
import { buildCoverage, coverageTotals } from "../repository/coverageModel";
import type { TraceSnapshot } from "../requirements/trace";
import { defectMetrics } from "./metricsModel";

function Ratio({ label, value, total, drill }: {label: string; value: number; total: number; drill?: () => void}) {
  return <div className="closeRatio">
    <span>{drill ? <button onClick={drill}>{label}</button> : label}</span>
    <progress max={total || 1} value={value} aria-label={label} />
    <small>{value} / {total}</small>
    <strong>{total ? Math.round((100 * value) / total) + "%" : "—"}</strong>
  </div>;
}

const states = ["Passed", "Failed", "Blocked", "Skipped", "Not run", "Needs retest", "Awaiting review", "Incomplete"];
function outcome(test: Case, attempts: Attempt[], build?: string) {
  if (test.needsRetest) return "Needs retest";
  if (!isCaseReady(test)) return "Awaiting review";
  const latest = new Map(attempts.filter((a) => !build || a.build === build)
    .filter((a) => matchesCaseVersion(test, a)).map((a) => [a.datasetId, a]));
  const selected = (test.datasetIds?.length ? test.datasetIds : [undefined]).map((dataset) => latest.get(dataset));
  if (selected.every((a) => !a)) return attempts.some((a) => (!build || a.build === build) && !matchesCaseVersion(test, a)) ? "Needs retest" : "Not run";
  if (selected.some((a) => a?.status === "fail")) return "Failed";
  if (selected.some((a) => a?.status === "blocked")) return "Blocked";
  if (selected.every((a) => a?.status === "pass")) return "Passed";
  if (selected.every((a) => a?.status === "pass" || a?.status === "skipped")) return "Skipped";
  return "Incomplete";
}

function outcomes(state: Pick<Workspace["state"], "cases" | "attempts" | "build">) {
  const attempts = new Map<number, Attempt[]>();
  for (const attempt of state.attempts) {
    const rows = attempts.get(attempt.case) ?? [];
    rows.push(attempt);
    attempts.set(attempt.case, rows);
  }
  return state.cases.map((test) => ({ test, label: outcome(test, attempts.get(test.id) ?? [], state.build) }));
}

export function Metrics({ w, go, loadCoverageTrend }: StageProps) {
  const s = w.state;
  const [history, setHistory] = useState<TraceSnapshot[]>();
  const [trendError, setTrendError] = useState("");
  const [selected, select] = useState("");
  const [defectsGroup, groupDefects] = useState<{ key: string; label: string; ids: number[] }>();
  useEffect(() => {
    if (!loadCoverageTrend) return;
    let current = true;
    void loadCoverageTrend().then((rows) => { if (current) { setHistory(rows); setTrendError(""); } })
      .catch((error) => { if (current) setTrendError(String(error)); });
    return () => { current = false; };
  }, [loadCoverageTrend, s.revision]);
  const cases = outcomes(s);
  const coverage = buildCoverage({ ...s, items: s.requirements }, { build: s.build, role: "all", source: "all" });
  const totals = coverageTotals(coverage);
  const m = s.metrics;
  const open = s.defects.filter((d) => d.status !== "closed");
  const matrix = defectMetrics(s.defects, s.cases, s.requirements);
  const drill = (label: string) => () => select(selected === label ? "" : label);
  const detail = cases.filter((entry) => entry.label === selected);
  return (
    <>
      <section className="stageCard">
        <h2>Coverage and results</h2>
        <Ratio label="Requirements mapped" value={m.mapped} total={m.total} drill={() => go("Coverage")} />
        <Ratio label="Acceptance criteria linked to a case" value={totals.mappedCriteria} total={totals.criteria} drill={() => go("Coverage")} />
        <Ratio label="Acceptance criteria passed" value={totals.passedCriteria} total={totals.criteria} drill={() => go("Coverage")} />
        <Ratio label="Risks with passing evidence" value={totals.testedRisks} total={totals.risks} drill={() => go("Risk Register")} />
        <Ratio label="Conclusive cases" value={m.conclusive} total={m.planned} drill={() => go("Test Runs")} />
        <Ratio label="Pass rate" value={m.passes} total={m.conclusive} drill={() => go("Evidence")} />
        <p>Pass rate counts cases with a current pass or fail for all configured data variants.</p>
      </section>
      <section className="stageCard">
        <h2>Execution progress</h2>
        <p>{s.attempts.length} attempts · {m.retries} retries · {open.length} unresolved defects</p>
        {states.map((label) => <Ratio key={label} label={label} value={cases.filter((entry) => entry.label === label).length} total={cases.length} drill={drill(label)} />)}
        {selected && <details open key={selected}>
          <summary>{selected} case details ({detail.length})</summary>
          {detail.slice(0, 100).map(({ test }) => <div className="closeRow" key={test.id}>TC-{test.id} · {test.title}</div>)}
          {detail.length > 100 && <small>Showing the first 100 cases.</small>}
          <button onClick={() => go("Test Cases")}>Open Test Cases</button>
        </details>}
      </section>
      <section className="stageCard">
        <h2>Defect distribution</h2>
        <p><button aria-expanded={defectsGroup?.key === "production"} onClick={() => {
          groupDefects(defectsGroup?.key === "production" ? undefined : {
            key: "production", label: "Found in production", ids: s.defects.filter((defect) => defect.foundInProduction).map((defect) => defect.id),
          });
        }}>{matrix.foundInProduction} of {s.defects.length} first found in production</button></p>
        <div className="closeFields">
          {([["By primary case module", matrix.byModule], ["By severity", matrix.bySeverity], ["Age in days", matrix.byAge]] as const).map(([label, rows]) => <section key={label}>
            <h3>{label}</h3>
            {!rows.length && <small>No defects recorded.</small>}
            {rows.map((row) => {
              const key = label + row.label;
              return <div className="closeRow" key={row.label}><strong>{row.label}</strong>
                <button aria-expanded={defectsGroup?.key === key} onClick={() => groupDefects(defectsGroup?.key === key ? undefined : { key, label: row.label, ids: row.ids })}>{row.open} open · {row.closed} closed</button>
              </div>;
            })}
          </section>)}
        </div>
        {defectsGroup && <details open key={defectsGroup.key}>
          <summary>{defectsGroup.label} ({defectsGroup.ids.length})</summary>
          {s.defects.filter((defect) => defectsGroup.ids.includes(defect.id)).slice(0, 100).map((defect) => <div className="closeRow" key={defect.id}>DF-{defect.id} · {defect.title}<small>{defect.status}</small></div>)}
          {defectsGroup.ids.length > 100 && <small>Showing the first 100 defects.</small>}
        </details>}
        <button onClick={() => go("Defects")}>Open defect details</button>
      </section>
      {!!loadCoverageTrend && <section className="stageCard">
        <h2>Release comparison</h2>
        {trendError ? <p role="alert">{trendError}</p> : !history ? <p>Loading earlier revisions…</p> : !history.length ? <p>Freeze a report snapshot before starting another revision to compare results.</p> :
          [...history].reverse().map((snapshot) => {
            const prior = outcomes(snapshot);
            const conclusive = prior.filter((row) => row.label === "Passed" || row.label === "Failed");
            return <div className="closeRow" key={snapshot.revision}>
              <div><strong>Revision {snapshot.revision}</strong><small>{snapshot.build || "Build unavailable"} · {new Date(snapshot.at).toLocaleDateString()}</small></div>
              <span>{prior.filter((row) => row.label === "Passed").length} passed / {conclusive.length} conclusive</span>
              <small>{snapshot.defects.filter((defect) => defect.status !== "closed").length} open defects</small>
            </div>;
          })}
      </section>}
    </>
  );
}
