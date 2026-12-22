import { SideEditor } from "../SideEditor";
import { useMemo, useState } from "react";
import { ChevronRight, Plus, Search } from "lucide-react";
import type { Case, Requirement } from "../../workspace";
import { code, type RecordSet } from "./model";
import { Picker } from "./Picker";
import { buildTrace, type TraceRow } from "./trace";
import "./traceability.css";

type Draft = Omit<Case, "id">;
type Props = {
  data: RecordSet;
  temporary: boolean;
  project: string;
  busy: boolean;
  error: string;
  writing: (value: boolean) => void;
  showDetails: () => void;
  inspect: (r: Requirement) => void;
  canInspect: boolean;
  add: (test: Draft) => Promise<boolean>;
};
const tc = (id: number) => "TC-" + String(id).padStart(3, "0");
const defectCode = (id: number) => "DEF-" + String(id).padStart(3, "0");
const criteriaCount = (r: Requirement) =>
  (r.criteria?.length ?? 0) + (r.acceptance?.trim() ? 1 : 0);
const openQuestions = (r: Requirement) =>
  r.clarifications?.filter((q) => q.status !== "Resolved") ?? [];
const defectCount = (row: TraceRow) =>
  row.cases.reduce((n, c) => n + c.defects.length, 0);
const results = [
  "Unmapped",
  "Not run",
  "Incomplete",
  "Failed",
  "Blocked",
  "Passed",
];
function includesTerm(
  { requirement: r, cases, dependencies, dependents }: TraceRow,
  term: string,
) {
  const contains = (v: string) => v.toLowerCase().includes(term);
  return (
    !term ||
    [
      code(r.id),
      r.title,
      r.module,
      r.feature,
      r.source,
      r.sourceType,
      ...(r.tags ?? []),
    ].some(contains) ||
    [...dependencies, ...dependents].some(
      (d) => contains(d.title) || contains(code(d.id)),
    ) ||
    cases.some(
      ({ test, attempts, defects }) =>
        [tc(test.id), test.title, test.key, test.expected].some(contains) ||
        attempts.some((a) => contains(a.evidence) || contains("Run " + a.id)) ||
        defects.some((d) => contains(defectCode(d.id)) || contains(d.title)),
    )
  );
}
function CaseForm({
  requirement,
  existing,
  busy,
  submit,
  cancel,
}: {
  requirement: Requirement;
  existing: Case[];
  busy: boolean;
  submit: (test: Draft) => void;
  cancel: () => void;
}) {
  const [title, name] = useState("");
  const [expected, expect] = useState("");
  const [key, map] = useState("");
  const [gate, choose] = useState("optional");
  const duplicate = existing.some((c) => c.key === key.trim());
  const invalid = [title, key, expected].some(
    (v) => new TextEncoder().encode(v).length > 4096,
  );
  const valid = title.trim() && expected.trim() && !duplicate && !invalid;
  return (
    <form
      className="traceForm"
      onSubmit={(e) => {
        e.preventDefault();
        if (valid && !busy)
          submit({
            req: requirement.id,
            title: title.trim(),
            expected: expected.trim(),
            gate,
            key: key.trim() || crypto.randomUUID(),
          });
      }}
    >
      <fieldset disabled={busy}>
        <b>New test case · {code(requirement.id)}</b>
        <label>
          Test case title
          <input
            autoFocus
            required
            value={title}
            onChange={(e) => name(e.target.value)}
          />
        </label>
        <label>
          Expected result
          <textarea
            required
            rows={3}
            value={expected}
            onChange={(e) => expect(e.target.value)}
          />
        </label>
        <div className="propertyGrid">
          <label>
            Mapping key
            <input
              placeholder="Auto-generated if empty"
              value={key}
              onChange={(e) => map(e.target.value)}
            />
          </label>
          <div className="pickField">
            Gate
            <Picker
              label="Gate"
              options={["optional", "mandatory", "latency"]}
              display={(v) => v[0].toUpperCase() + v.slice(1)}
              value={gate}
              onChange={choose}
            />
          </div>
        </div>
        <small>
          Use a unique report key for automated tests. A linked requirement
          cannot be archived.
        </small>
        {(duplicate || invalid) && (
          <small role="alert">
            {duplicate
              ? "Mapping key already used."
              : "Maximum 4,096 bytes per field."}
          </small>
        )}
        <div className="reqButtons">
          <button type="button" onClick={cancel}>
            Cancel
          </button>
          <button className="primary" disabled={!valid}>
            Create test case
          </button>
        </div>
      </fieldset>
    </form>
  );
}

function Evidence({ cases }: { cases: TraceRow["cases"] }) {
  return (
    <div className="traceCases">
      <h3>Test cases · {cases.length}</h3>
      {!cases.length && <p>No linked test cases.</p>}
      {cases.map(({ test, attempts, latest, defects }) => (
        <details key={test.id}>
          <summary>
            <ChevronRight />
            <span>
              {tc(test.id)} · {test.title}
            </span>
            <b>{latest?.status ?? "Not run"}</b>
          </summary>
          <p>
            <strong>Expected</strong> {test.expected}
          </p>
          <p>
            <strong>Mapping key</strong> {test.key} · {test.gate}
          </p>
          {[...attempts].reverse().map((a) => (
            <div className="traceAttempt" key={a.id}>
              <small>
                Run {a.id} · {a.status} · {a.source} ·{" "}
                {new Date(a.at).toLocaleString()}
                {a.retryOf ? " · Retry of " + a.retryOf : ""}
              </small>
              <p>{a.evidence || "No evidence recorded."}</p>
            </div>
          ))}
          {defects.map((d) => (
            <p key={d.id}>
              <strong>
                {defectCode(d.id)} · {d.status}
              </strong>{" "}
              {d.title} · Run {d.attempt}
              {d.retest ? " · Retest " + d.retest : ""}
            </p>
          ))}
        </details>
      ))}
    </div>
  );
}
function Context({ row, jump }: { row: TraceRow; jump: (id: number) => void }) {
  const r = row.requirement;
  const links = (items: Requirement[]) =>
    items.length
      ? items.map((item) => (
          <button
            key={item.id}
            disabled={item.archived}
            onClick={() => jump(item.id)}
          >
            {code(item.id)} · {item.title}
            {item.archived ? " (archived)" : ""}
          </button>
        ))
      : "None";
  return (
    <div className="traceContext">
      <h3>Source & relationships</h3>
      <p>
        {[r.sourceType, r.source].filter(Boolean).join(" · ") ||
          "No source recorded"}
      </p>
      <strong>Depends on</strong>
      <div>{links(row.dependencies)}</div>
      <strong>Used by</strong>
      <div>{links(row.dependents)}</div>
      <details>
        <summary>
          <ChevronRight />
          Acceptance criteria · {criteriaCount(r)}
        </summary>
        {r.acceptance && <p>{r.acceptance}</p>}
        {r.criteria?.map((c) => (
          <p key={c.id}>
            {c.format === "Text"
              ? c.text
              : "Given " + c.given + "\nWhen " + c.when + "\nThen " + c.then}
          </p>
        ))}
        {!criteriaCount(r) && <p>No criteria yet.</p>}
      </details>
      <details>
        <summary>
          <ChevronRight />
          Risks · {r.risks?.length ?? 0}
        </summary>
        {r.risks?.map((risk) => (
          <p key={risk.id}>
            {risk.title} · {risk.status}
          </p>
        ))}
        {!r.risks?.length && <p>No scored risks.</p>}
      </details>
      <details>
        <summary>
          <ChevronRight />
          Unresolved questions · {openQuestions(r).length}
        </summary>
        {openQuestions(r).map((q) => (
          <p key={q.id}>
            {q.question}
            {q.blocking ? " · Blocking" : ""}
          </p>
        ))}
        {!openQuestions(r).length && <p>No unresolved questions.</p>}
      </details>
    </div>
  );
}

export function Traceability({
  data,
  temporary,
  project,
  busy,
  error,
  writing,
  showDetails,
  inspect,
  canInspect,
  add,
}: Props) {
  const rows = useMemo(() => buildTrace(data), [data]);
  const [query, search] = useState("");
  const [result, filter] = useState("");
  const [gap, gaps] = useState("");
  const [expanded, expand] = useState<number>();
  const [creating, create] = useState(false);
  const [message, notify] = useState("");
  const mapped = rows.filter((row) => row.cases.length).length;
  const term = query.trim().toLowerCase();
  const visible = rows.filter(
    (row) =>
      (!result || result === row.result) &&
      includesTerm(row, term) &&
      (!gap ||
        (gap === "No criteria" && !criteriaCount(row.requirement)) ||
        (gap === "With defects" && defectCount(row) > 0) ||
        (gap === "Blocking questions" &&
          openQuestions(row.requirement).some((q) => q.blocking))),
  );
  function clear() {
    filter("");
    search("");
    gaps("");
  }
  function jump(id: number) {
    clear();
    expand(id);
    requestAnimationFrame(() =>
      document
        .querySelector(".reqPage:not([hidden]) .traceLine[aria-expanded=true]")
        ?.scrollIntoView({ block: "nearest" }),
    );
  }
  function compose(value: boolean) {
    create(value);
    writing(value);
    notify("");
  }
  async function submit(test: Draft) {
    if (await add(test)) {
      compose(false);
      clear();
      notify("Test case linked to " + code(test.req));
    }
  }
  const frozen = creating || busy;
  return (
    <section className="tracePage">
      <div className="reqHeader">
        <h1>Traceability</h1>
        <small>Revision {data.revision}</small>
      </div>
      <div className="contextLine">
        {temporary
          ? "Temporary workspace · Changes are lost on reload."
          : project + (data.locked ? " · Read only" : " · Active requirements")}
      </div>
      {!rows.length ? (
        <div className="reqEmpty">
          <h2>No active requirements</h2>
          <p>Create or restore a requirement to start mapping tests.</p>
          <button onClick={showDetails}>Open Details</button>
        </div>
      ) : (
        <>
          <div className="traceCoverage">
            <div>
              <b>{Math.round((100 * mapped) / rows.length)}%</b> mapped
            </div>
            <progress
              aria-label="Requirements with linked test cases"
              value={mapped}
              max={rows.length}
            />
            <small>
              {mapped} of {rows.length} requirements ·{" "}
              {rows.filter((r) => r.result === "Passed").length} passed
            </small>
            <button
              disabled={frozen}
              aria-pressed={result === "Unmapped"}
              onClick={() => {
                clear();
                filter(result === "Unmapped" ? "" : "Unmapped");
              }}
            >
              {rows.length - mapped} unmapped
            </button>
          </div>
          <div className="reqToolbar">
            <label className="reqSearch">
              <Search />
              <input
                type="search"
                aria-label="Search traceability"
                disabled={frozen}
                value={query}
                onChange={(e) => search(e.target.value)}
                placeholder="Requirement, case, evidence or defect…"
              />
            </label>
            <Picker
              label="Execution result"
              disabled={frozen}
              clear
              placeholder="All results"
              options={results}
              value={result}
              onChange={filter}
            />
            <Picker
              label="Trace filter"
              disabled={frozen}
              clear
              placeholder="All requirements"
              options={["No criteria", "With defects", "Blocking questions"]}
              value={gap}
              onChange={gaps}
            />
            {!!(query || result || gap) && (
              <button disabled={frozen} onClick={clear}>
                Clear filters
              </button>
            )}
          </div>
          {error && <div role="alert">{error}</div>}
          {message && <small role="status">{message}</small>}
          <div className="traceHead">
            <span>Requirement</span>
            <span>Criteria</span>
            <span>Cases</span>
            <span>Result</span>
            <span>Defects</span>
          </div>
          {!visible.length && <p>No matching requirements.</p>}
          {visible.map((row) => {
            const r = row.requirement;
            return (
              <article key={r.id}>
                <button
                  className="traceLine"
                  disabled={frozen}
                  aria-expanded={expanded === r.id}
                  onClick={() => {
                    expand(expanded === r.id ? undefined : r.id);
                    notify("");
                  }}
                >
                  <span>
                    <ChevronRight />
                    <small>{code(r.id)}</small>
                    <span title={r.title}>{r.title}</span>
                  </span>
                  <span>{criteriaCount(r)}</span>
                  <span>{row.cases.length}</span>
                  <span data-outcome={row.result}>{row.result}</span>
                  <span>{defectCount(row)}</span>
                </button>
                {expanded === r.id && (
                  <div className="tracePanel">
                    <div className="traceTitle">
                      <b>{r.title}</b>
                      <button
                        disabled={creating || !canInspect}
                        onClick={() => inspect(r)}
                      >
                        Open Details
                      </button>
                      {!data.locked && !creating && (
                        <button
                          disabled={busy}
                          className="primary"
                          onClick={() => compose(true)}
                        >
                          <Plus />
                          Add test case
                        </button>
                      )}
                    </div>
                    {creating && (
                      <SideEditor
                        title="Add test case"
                        busy={busy}
                        close={() => compose(false)}
                        error={error}
                      >
                        <CaseForm
                          requirement={r}
                          existing={data.cases}
                          busy={busy}
                          submit={submit}
                          cancel={() => compose(false)}
                        />
                      </SideEditor>
                    )}
                    <div className="traceSplit">
                      <Context row={row} jump={jump} />
                      <Evidence cases={row.cases} />
                    </div>
                  </div>
                )}
              </article>
            );
          })}
        </>
      )}
    </section>
  );
}
