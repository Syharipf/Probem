import { useMemo, useState } from "react";
import { Search } from "lucide-react";
import type { StageProps } from "../stage";
import { code } from "../requirements/model";
import { buildTrace } from "../requirements/trace";
import { caseName } from "../execution/Evidence";
import "./coverage.css";

function Ratio({
  name,
  count,
  total,
}: {
  name: string;
  count: number;
  total: number;
}) {
  return (
    <div>
      <small>{name}</small>
      <strong>
        {total ? Math.round((100 * count) / total) + "%" : "—"}
      </strong>{" "}
      {count} / {total}
      <progress aria-label={name} max={total || 1} value={count} />
    </div>
  );
}

export function Coverage({ w: { state }, temporary, go }: StageProps) {
  const [query, search] = useState("");
  const [scoped, setScoped] = useState(false);
  const [gaps, setGaps] = useState(false);
  const all = useMemo(
    () => buildTrace({ ...state, items: state.requirements }),
    [state],
  );
  const scope = new Set(state.scope?.requirements);
  const rows = scoped ? all.filter((r) => scope.has(r.requirement.id)) : all;
  const cases = rows.flatMap((r) => r.cases);
  const term = query.trim().toLowerCase();
  const visible = rows.filter(
    ({ requirement: r, cases, result }) =>
      (!gaps || result !== "Passed") &&
      [
        code(r.id),
        r.title,
        r.module,
        r.priority,
        result,
        ...cases.map((c) => caseName(c.test)),
      ].some((v) => v?.toLowerCase().includes(term)),
  );
  return (
    <div className="caseCoverage">
      <div className="reqHeader">
        <h1>Coverage</h1>
        <div className="reqButtons">
          <button aria-pressed={!scoped} onClick={() => setScoped(false)}>
            All active
          </button>
          <button aria-pressed={scoped} onClick={() => setScoped(true)}>
            In scope
          </button>
        </div>
      </div>
      <div className="contextLine">
        Revision {state.revision}
        {temporary ? " · Session only" : ""} · Latest result per test case{" "}
        <button onClick={() => go("Scope & Objectives")}>Review scope</button>
      </div>
      <div className="coverageRatios">
        <Ratio
          name="Requirements mapped"
          count={rows.filter((r) => r.cases.length).length}
          total={rows.length}
        />
        <Ratio
          name="Cases attempted"
          count={cases.filter((c) => c.latest).length}
          total={cases.length}
        />
        <Ratio
          name="Requirements fully passing"
          count={rows.filter((r) => r.result === "Passed").length}
          total={rows.length}
        />
      </div>
      <div className="reqToolbar">
        <label className="reqSearch">
          <Search />
          <input
            type="search"
            aria-label="Search coverage"
            placeholder="Search requirements, results or test cases…"
            value={query}
            onChange={(e) => search(e.target.value)}
          />
        </label>
        <label>
          <input
            type="checkbox"
            checked={gaps}
            onChange={(e) => setGaps(e.target.checked)}
          />{" "}
          Only gaps
        </label>
        <button onClick={() => go("Test Cases")}>Test Cases</button>
        <button onClick={() => go("Traceability")}>Traceability</button>
      </div>
      {!visible.length && (
        <div role="status">
          {!all.length ? (
            <button onClick={() => go("Details")}>
              Add a requirement in Details
            </button>
          ) : !rows.length ? (
            "No active requirements in scope."
          ) : gaps && !term ? (
            "All selected requirements pass."
          ) : (
            "No matches."
          )}
        </div>
      )}
      {visible.map(({ requirement: r, cases, result }) => (
        <details key={r.id}>
          <summary>
            <small>{code(r.id)}</small>
            <strong>{r.title}</strong>
            <small>
              {cases.filter((c) => c.latest).length}/{cases.length} attempted
            </small>
            <span data-result={result}>{result}</span>
          </summary>
          <div className="coverageDetail">
            <small>
              {r.priority} priority ·{" "}
              {scope.has(r.id) ? "In scope" : "Outside selected scope"}
            </small>
            {cases.map(({ test, latest, attempts }) => (
              <div key={test.id}>
                <span>{caseName(test)}</span>
                <small>
                  {attempts.length} attempts · {latest?.status ?? "Not run"}
                </small>
              </div>
            ))}
            <button
              onClick={() =>
                go(
                  !cases.length
                    ? "Test Cases"
                    : cases.some((c) => !c.latest && c.test.gate === "latency")
                      ? cases.find(
                          (c) => !c.latest && c.test.gate === "latency",
                        )?.test.key === "k6"
                        ? "k6"
                        : "JMeter"
                      : cases.some((c) => !c.latest)
                        ? "Manual Testing"
                        : "Evidence",
                )
              }
            >
              {!cases.length
                ? "Map a test case"
                : cases.some((c) => !c.latest)
                  ? "Open execution"
                  : "Review evidence"}
            </button>
          </div>
        </details>
      ))}
    </div>
  );
}
