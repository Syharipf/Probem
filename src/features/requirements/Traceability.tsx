import { SideEditor } from "../SideEditor";
import { useMemo, useState } from "react";
import { ChevronRight, Plus, Search } from "lucide-react";
import type { Case, Criterion, Requirement } from "../../workspace";
import { code, type RecordSet } from "./model";
import { Picker } from "./Picker";
import { buildTrace, type TraceRow, type TraceSnapshot } from "./trace";
import "./traceability.css";

type Draft = Omit<Case, "id"> & { criterionId?: number; preconditions?: string; steps?: string };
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
  loadPrevious?: () => Promise<TraceSnapshot | null>;
  exportMatrix: (format: "pdf" | "xlsx", rows: TraceRow[]) => Promise<void>;
  spreadsheet: boolean;
  add: (test: Draft) => Promise<boolean>;
};
const tc = (id: number) => "TC-" + String(id).padStart(3, "0");
const defectCode = (id: number) => "DEF-" + String(id).padStart(3, "0");
const criteriaCount = (r: Requirement) =>
  (r.criteria?.length ?? 0) + (r.acceptance?.trim() ? 1 : 0);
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
  criterion,
  existing,
  busy,
  submit,
  cancel,
}: {
  requirement: Requirement;
  criterion?: Criterion;
  existing: Case[];
  busy: boolean;
  submit: (test: Draft) => void;
  cancel: () => void;
}) {
  const [title, name] = useState(criterion ? requirement.title + " · AC-" + criterion.id : "");
  const [expected, expect] = useState(criterion?.then || criterion?.text || "");
  const [preconditions, setPreconditions] = useState(criterion?.given ?? "");
  const [steps, setSteps] = useState(criterion?.when ?? "");
  const [key, map] = useState("");
  const [gate, choose] = useState("optional");
  const [testType,setTestType]=useState<Case["testType"]>("functional");
  const duplicate = existing.some((c) => c.key === key.trim());
  const invalid = [title, key, expected, preconditions, steps].some(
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
            testType,
            review:"Draft",
            criterionId: criterion?.id,
            preconditions: preconditions.trim() || undefined,
            steps: steps.trim() || undefined,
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
          Preconditions
          <textarea value={preconditions} onChange={(e) => setPreconditions(e.target.value)} />
        </label>
        <label>
          Steps
          <textarea value={steps} onChange={(e) => setSteps(e.target.value)} />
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
            Release role
            <Picker
              label="Release role"
              options={["optional", "mandatory"]}
              display={(v) => v[0].toUpperCase() + v.slice(1)}
              value={gate}
              onChange={choose}
            />
          </div>
          <div className="pickField">Test type<Picker label="Test type" value={testType??"functional"}
            options={["functional","performance"]} onChange={v=>setTestType(v as Case["testType"])} /></div>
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

function Evidence({ cases, build }: { cases: TraceRow["cases"]; build?: string }) {
  return (
    <div className="traceCases">
      <h3>Test cases · {cases.length}</h3>
      {!cases.length && <p>No linked test cases.</p>}
      {cases.map(({ test, attempts, latest, defects, buildStatus }) => (
        <details key={test.id}>
          <summary>
            <ChevronRight />
            <span>
              {tc(test.id)} · {test.title}
            </span>
            <b>{test.needsRetest ? "Needs retest" : buildStatus === "old" ? "Stale build" : buildStatus === "unknown" ? "Unknown build" : latest?.status ?? "Not run"}</b>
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
                {a.build ? " · Build " + a.build : ""}
                {build && (a.build ? (a.build !== build && " · Stale build") : " · Unknown build")}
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
function Context({ row, jump, addGap }: {
  row: TraceRow;
  jump: (id: number) => void;
  addGap?: (criterion: Criterion) => void;
}) {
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
          <div className="traceCriterion" key={c.id}>
            <p>{c.format === "Text"
              ? c.text
              : "Given " + c.given + "\nWhen " + c.when + "\nThen " + c.then}</p>
            {!linked(row, c) && (
              <div className="traceActions">
                <small>AC-{c.id} · No linked test case</small>
                {addGap && <button onClick={() => addGap(c)}>Add test case for AC-{c.id}</button>}
              </div>
            )}
          </div>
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
          Unresolved questions · {row.questions.length}
        </summary>
        {row.questions.map(({ q, key }) => (
          <p key={key}>
            {q.question}
            {q.blocking ? " · Blocking" : ""}
          </p>
        ))}
        {!row.questions.length && <p>No unresolved questions.</p>}
      </details>
    </div>
  );
}

function linked(row: TraceRow, criterion: Criterion) {
  return row.cases.some(({ test }) => criterion.caseIds?.includes(test.id));
}

function coverage(rows: TraceRow[]) {
  const criteria = rows.flatMap((row) =>
    (row.requirement.criteria ?? []).map((criterion) => linked(row, criterion)),
  );
  return [
    { label: "Requirements mapped", count: rows.filter((row) => row.cases.length).length, total: rows.length },
    { label: "Requirements with criteria", count: rows.filter((row) => criteriaCount(row.requirement) > 0).length, total: rows.length },
    { label: "Criteria linked", count: criteria.filter(Boolean).length, total: criteria.length },
    { label: "Requirements passed", count: rows.filter((row) => row.result === "Passed").length, total: rows.length },
  ];
}

function percent(count: number, total: number) {
  return total ? Math.round((100 * count) / total) : 0;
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
  loadPrevious,
  exportMatrix,
  spreadsheet,
}: Props) {
  const rows = useMemo(() => buildTrace(data), [data]);
  const [query, search] = useState("");
  const [result, filter] = useState("");
  const [gap, gaps] = useState("");
  const [expanded, expand] = useState<number>();
  const [seed, setSeed] = useState<Criterion>();
  const [previous, setPrevious] = useState<TraceSnapshot>();
  const [operation, setOperation] = useState(false);
  const [actionError, setActionError] = useState("");
  const [creating, create] = useState(false);
  const [message, notify] = useState("");
  const metrics = coverage(rows);
  const priorRows = useMemo(() => previous ? buildTrace(previous) : [], [previous]);
  const priorMetrics = previous ? coverage(priorRows) : undefined;
  const priorResults = new Map(priorRows.map((row) => [row.requirement.id, row]));
  const currentIds = new Set(rows.map((row) => row.requirement.id));
  const removedRows = priorRows.filter((row) => !currentIds.has(row.requirement.id));
  async function runAction(run: () => Promise<void>) {
    setOperation(true);
    setActionError("");
    notify("");
    try {
      await run();
    } catch (e) {
      setActionError(String(e));
    } finally {
      setOperation(false);
    }
  }
  const term = query.trim().toLowerCase();
  const visible = rows.filter(
    (row) =>
      (!result || result === row.result) &&
      includesTerm(row, term) &&
      (!gap ||
        (gap === "No criteria" && !criteriaCount(row.requirement)) ||
        (gap === "Unlinked criteria" && row.requirement.criteria?.some((criterion) => !linked(row, criterion))) ||
        (gap === "Stale build" && row.cases.some(({ buildStatus }) => buildStatus === "old" || buildStatus === "unknown")) ||
        (gap === "With defects" && defectCount(row) > 0) ||
        (gap === "Blocking questions" &&
          row.questions.some(({ q }) => q.blocking))),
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
  function compose(value: boolean, criterion?: Criterion) {
    setSeed(criterion);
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
  const frozen = creating || busy || operation;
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
            {metrics.map(({ label, count, total }, index) => (
              <div className="traceMetric" key={label}>
                <div><b>{percent(count, total)}%</b> {label}</div>
                <progress aria-label={label} value={count} max={total || 1} />
                <small>{count} of {total}{priorMetrics &&
                  " · Previous " + percent(priorMetrics[index].count, priorMetrics[index].total) + "%"}</small>
              </div>
            ))}
            <button
              className="filterToggle"
              disabled={frozen}
              aria-pressed={result === "Unmapped"}
              onClick={() => {
                clear();
                filter(result === "Unmapped" ? "" : "Unmapped");
              }}
            >
              {rows.length - metrics[0].count} unmapped
            </button>
          </div>
          <div className="traceActions">
            {loadPrevious && <button disabled={frozen} aria-pressed={!!previous}
              onClick={() => {
                if (previous) setPrevious(undefined);
                else void runAction(async () => {
                  const snapshot = await loadPrevious();
                  if (snapshot) setPrevious(snapshot);
                  else notify("No previous revision available.");
                });
              }}>{previous ? "Close comparison" : "Compare previous revision"}</button>}
            <button disabled={frozen || !visible.length}
              onClick={() => void runAction(() => exportMatrix("pdf", visible))}>Export PDF</button>
            {spreadsheet && <button disabled={frozen || !visible.length}
              onClick={() => void runAction(() => exportMatrix("xlsx", visible))}>Export XLSX</button>}
          </div>
          {previous && <p>Compared with revision {previous.revision} · Build {previous.build} · {new Date(previous.at).toLocaleString()}</p>}
          {previous && removedRows.length > 0 && <details>
            <summary>{removedRows.length} requirements removed from active scope</summary>
            {removedRows.map(({ requirement, result }) => <p key={requirement.id}>{code(requirement.id)} · {requirement.title} · Was {result}</p>)}
          </details>}
          {actionError && <div role="alert">{actionError}</div>}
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
              options={["No criteria", "Unlinked criteria", "Stale build", "With defects", "Blocking questions"]}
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
          <div className="scrollRegion traceRows" role="region" aria-label="Traceability results" tabIndex={0}>
            <div className="traceHead scrollHeader">
              <span>Requirement</span>
              <span>Criteria</span>
              <span>Cases</span>
              <span>Result</span>
              <span>Defects</span>
            </div>
            {!visible.length && <p>No matching requirements.</p>}
            {visible.map((row) => {
            const r = row.requirement;
            const prior = priorResults.get(r.id);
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
                  <span>{criteriaCount(r)}{prior && criteriaCount(prior.requirement) !== criteriaCount(r) && <small> · Was {criteriaCount(prior.requirement)}</small>}</span>
                  <span>{row.cases.length}{prior && prior.cases.length !== row.cases.length && <small> · Was {prior.cases.length}</small>}</span>
                  <span data-outcome={row.result}>{row.result}
                    {previous && prior?.result !== row.result &&
                      <small>{prior ? " · Was " + prior.result : " · New"}</small>}
                  </span>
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
                          {row.cases.length ? "Add test case" : "Cover unmapped requirement"}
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
                          criterion={seed}
                          existing={data.cases}
                          busy={busy}
                          submit={submit}
                          cancel={() => compose(false)}
                        />
                      </SideEditor>
                    )}
                    <div className="traceSplit">
                      <Context row={row} jump={jump}
                        addGap={frozen || data.locked ? undefined : (criterion) => compose(true, criterion)} />
                      <Evidence cases={row.cases} build={data.build} />
                    </div>
                  </div>
                )}
              </article>
            );
            })}
          </div>
        </>
      )}
    </section>
  );
}
