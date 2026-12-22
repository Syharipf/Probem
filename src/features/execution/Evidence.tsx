import { FindingFiles } from "./FindingFiles";
import { canTest, type StageProps } from "../stage";
import { origin } from "./origin";
import { useId, useMemo, useState } from "react";
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Search,
  RotateCcw,
} from "lucide-react";
import { time, type Attempt, type Case } from "../../workspace";
import { Picker } from "../requirements/Picker";
import "./evidence.css";

const code = (id: number) => "TC-" + String(id).padStart(3, "0");
export const caseName = (c: Case) => code(c.id) + " · " + c.title;
const outcomes = new Map([
  ["", "All"],
  ["pass", "Passed"],
  ["fail", "Failed"],
  ["blocked", "Blocked"],
  ["skipped", "Skipped"],
  ["unknown", "Unknown"],
]);
const pageSize = 25;

export function AttemptDetails({
  stage,
  readOnly,
  attempt: a,
  test,
}: {
  stage: StageProps;
  readOnly?: boolean;
  attempt: Attempt;
  test?: Case;
}) {
  const k6 = a.k6;
  const p95 =
    k6?.p95Ms ??
    (a.samples.length
      ? [...a.samples].sort((x, y) => x - y)[
          Math.ceil(a.samples.length * 0.95) - 1
        ]
      : undefined);
  return (
    <div className="evidenceDetail">
      <div>
        <b>Expected result</b>
        <p>{test?.expected || "No expected result recorded."}</p>
      </div>
      <div>
        <b>Actual result · A{a.id}</b>
        <p>{a.evidence || "No text evidence recorded."}</p>
      </div>
      <FindingFiles
        file={stage?.file}
        ids={a.attachments}
        disabled={stage?.busy}
        append={
          !readOnly && canTest(stage.role) && stage.w.state.ready
            ? (id) =>
                stage.act("finding_files", {
                  kind: "attempt",
                  id: a.id,
                  attachments: [id],
                })
            : undefined
        }
      />
      <small>
        {time(a.at)} · {origin(a)}
        {a.retryOf && " · Retry of A" + a.retryOf}
        {p95 !== undefined && (
          <>
            {" "}
            · {k6 ? k6.requests + " requests" : a.samples.length + " samples"} ·
            p95 {p95} ms
          </>
        )}
        {k6 && (
          <>
            {" "}
            · Failure rate {Number((100 * k6.failureRate).toFixed(3))}% · Checks
            and thresholds {k6.thresholdsPassed ? "passed" : "failed"}
          </>
        )}
      </small>
    </div>
  );
}

export function Evidence({
  stage,
  cases,
  attempts,
}: {
  stage: StageProps;
  cases: Case[];
  attempts: Attempt[];
}) {
  const [query, search] = useState("");
  const [status, filter] = useState("");
  const [source, choose] = useState("");
  const [latest, limit] = useState(false);
  const [selected, expand] = useState<number>();
  const [page, move] = useState(0);
  const id = useId();
  const byCase = useMemo(() => new Map(cases.map((c) => [c.id, c])), [cases]);
  const sources = useMemo(
    () => [...new Set(attempts.map(origin))].sort(),
    [attempts],
  );
  const term = query.trim().toLowerCase();
  const { counts, rows } = useMemo(() => {
    const seen = new Set<number>();
    const counts = new Map<string, number>();
    const rows: Attempt[] = [];
    for (let i = attempts.length - 1; i >= 0; i--) {
      const a = attempts[i];
      if (latest && seen.has(a.case)) continue;
      seen.add(a.case);
      if (source && source !== origin(a)) continue;
      const test = byCase.get(a.case);
      if (
        term &&
        ![
          "A" + a.id,
          code(a.case),
          test?.title,
          origin(a),
          a.evidence,
          ...(a.attachments ?? []).map((key) => key.slice(33)),
          a.status,
          outcomes.get(a.status),
        ].some((text) => text?.toLowerCase().includes(term))
      )
        continue;
      counts.set(a.status, (counts.get(a.status) ?? 0) + 1);
      rows.push(a);
    }
    return { counts, rows };
  }, [attempts, byCase, source, term, latest]);
  const results = status ? rows.filter((a) => a.status === status) : rows;
  const pages = Math.ceil(results.length / pageSize);
  const current = Math.min(page, Math.max(0, pages - 1));
  const start = current * pageSize;
  function reset() {
    move(0);
    expand(undefined);
  }
  function clear() {
    search("");
    filter("");
    choose("");
    limit(false);
    reset();
  }
  if (!attempts.length)
    return (
      <div className="evidenceEmpty">
        <strong>No results recorded yet</strong>
        <p>Record a test result or import a report to see the evidence here.</p>
      </div>
    );
  return (
    <div className="evidence">
      <div className="reqToolbar">
        <label className="reqSearch">
          <Search />
          <input
            type="search"
            aria-label="Search evidence"
            placeholder="Search case, attempt or evidence…"
            value={query}
            onChange={(e) => {
              search(e.target.value);
              reset();
            }}
          />
        </label>
        {(sources.length > 1 || source) && (
          <Picker
            label="Filter source"
            value={source}
            clear
            placeholder="All sources"
            onChange={(v) => {
              choose(v);
              reset();
            }}
            options={sources}
          />
        )}
        <label className="evidenceLatest">
          <input
            type="checkbox"
            checked={latest}
            onChange={(e) => {
              limit(e.target.checked);
              reset();
            }}
          />
          Latest per case
        </label>
      </div>
      <div className="evidenceFilters" role="group" aria-label="Filter outcome">
        {[...outcomes].map(([value, label]) => (
          <button
            key={value}
            aria-pressed={status === value}
            onClick={() => {
              filter(value);
              reset();
            }}
          >
            {label}{" "}
            <span>{value ? (counts.get(value) ?? 0) : rows.length}</span>
          </button>
        ))}
      </div>
      <div className="evidenceMeta">
        <small role="status">
          {results.length
            ? `${start + 1}–${Math.min(start + pageSize, results.length)} of ${results.length}`
            : "0"}{" "}
          attempts · Newest first
        </small>
        {(query || source || status || latest) && (
          <button onClick={clear}>
            <RotateCcw />
            Reset filters
          </button>
        )}
      </div>
      {!results.length ? (
        <div className="evidenceEmpty">
          <strong>No matching evidence</strong>
          <p>Try another search or reset the filters.</p>
        </div>
      ) : (
        <>
          <div className="evidenceLine evidenceHead">
            <span>Attempt</span>
            <span>Test case</span>
            <span>Result</span>
            <span>Source</span>
            <span>Recorded (UTC)</span>
          </div>
          {results.slice(start, start + pageSize).map((a) => {
            const test = byCase.get(a.case),
              open = selected === a.id;
            return (
              <article key={a.id}>
                <button
                  className="evidenceLine"
                  onClick={() => expand(open ? undefined : a.id)}
                  aria-expanded={open}
                  aria-controls={open ? id + ":" + a.id : undefined}
                >
                  <span className="attemptCode">
                    A{a.id}
                    {a.retryOf && <small>↳ A{a.retryOf}</small>}
                  </span>
                  <span className="attemptTitle">
                    <small>
                      {code(a.case)}
                      {!!a.attachments?.length &&
                        " · " +
                          a.attachments.length +
                          (a.attachments.length === 1 ? " file" : " files")}
                    </small>
                    {test?.title || "Unknown case"}
                  </span>
                  <span className="recordStatus" data-outcome={a.status}>
                    {outcomes.get(a.status) ?? a.status}
                  </span>
                  <span className="attemptSource" title={origin(a)}>
                    {origin(a)}
                  </span>
                  <time dateTime={a.at} title={time(a.at)}>
                    {time(a.at).slice(0, 16)}
                  </time>
                  <ChevronDown aria-hidden />
                </button>
                {open && (
                  <div id={id + ":" + a.id}>
                    <AttemptDetails stage={stage} attempt={a} test={test} />
                  </div>
                )}
              </article>
            );
          })}
          {pages > 1 && (
            <div className="evidencePager">
              <button
                disabled={!current}
                aria-label="Previous page"
                onClick={() => {
                  expand(undefined);
                  move(current - 1);
                }}
              >
                <ChevronLeft />
              </button>
              {current + 1} / {pages}
              <button
                disabled={current + 1 >= pages}
                aria-label="Next page"
                onClick={() => {
                  expand(undefined);
                  move(current + 1);
                }}
              >
                <ChevronRight />
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
