import { FindingFiles } from "./FindingFiles";
import { SideEditor } from "../SideEditor";
import { canTest, executionReady, type StageProps } from "../stage";
import { origin } from "./origin";
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Search,
  RotateCcw,
} from "lucide-react";
import { time, type Attempt, type Case } from "../../workspace";
import { Picker } from "../requirements/Picker";
import { attemptMatchesBuild } from "../planning/criteria";
import { stepLines } from "../repository/steps";
import "./evidence.css";

const code = (id: number) => "TC-" + String(id).padStart(3, "0");
export const caseName = (c: Case) => code(c.id) + " · " + c.title + (c.needsRetest ? " · Needs retest" : "");
const outcomes = new Map([
  ["", "All"],
  ["pass", "Passed"],
  ["fail", "Failed"],
  ["blocked", "Blocked"],
  ["skipped", "Skipped"],
  ["unknown", "Unknown"],
]);
const pageSize = 25;

function percentile(attempt: Attempt) {
  return attempt.k6?.p95Ms ?? (attempt.samples.length
    ? [...attempt.samples].sort((a, b) => a - b)[Math.ceil(attempt.samples.length * 0.95) - 1]
    : undefined);
}

function quarantined(attempt: Attempt) {
  return [...(attempt.corrections ?? [])].reverse().find(row => typeof row.quarantine === "boolean")?.quarantine === true;
}

type ReportArtifact = { index: number; name: string; mime: string; bytes: number };

function ReportArtifacts({ stage, job }: { stage: StageProps; job: number }) {
  const [items, setItems] = useState<ReportArtifact[]>();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  if (!stage.file) return null;
  return <div>
    {items === undefined ? <button type="button" disabled={loading || stage.busy} onClick={async () => {
      setLoading(true);
      setError("");
      try {
        const artifacts = await stage.file?.<ReportArtifact[]>("report_artifacts", { id: job });
        if (artifacts) setItems(artifacts);
      } catch (error) {
        setError(String(error));
      } finally { setLoading(false); }
    }}>{loading ? "Checking attachments…" : "Show report attachments"}</button> :
      items.length ? <ul>{items.map(item => <li key={item.index}>
        <button type="button" disabled={stage.busy} onClick={async () => {
          setError("");
          try { await stage.file?.("download_report_artifact", { id: job, index: item.index }); }
          catch (error) { setError(String(error)); }
        }}>
          Save {item.mime === "image/png" ? "screenshot" : "Playwright trace"} · {item.name}
        </button>
        <small>{Math.ceil(item.bytes / 1024)} KiB</small>
      </li>)}</ul> : <p>No embedded trace or screenshot.</p>}
    {error && <p role="alert">{error}</p>}
  </div>;
}

function EvidenceAnalysis({ stage, attempts }: { stage: StageProps; attempts: Attempt[] }) {
  const [run, selectRun] = useState("");
  const [attachments, includeAttachments] = useState(false);
  const errors = new Map<string, number>();
  const runs = stage.w.state.testRuns?.filter(run => attempts.some(attempt => attempt.runId === run.id)) ?? [];
  const performance = new Map<string, { label: string; values: number[] }>();
  const quarantineCount = attempts.filter(quarantined).length;
  for (const attempt of attempts) {
    if (attempt.status === "fail" && !quarantined(attempt)) {
      const message = attempt.evidence.trim().replace(/\s+/g, " ") || "No error description";
      errors.set(message, (errors.get(message) ?? 0) + 1);
    }
    const p95 = percentile(attempt);
    if (p95 === undefined) continue;
    const key = attempt.runId || (attempt.reportJob ? "J" + attempt.reportJob : "A" + attempt.id);
    const group = performance.get(key) ?? { label: runs.find(run => run.id === key)?.title ?? key, values: [] };
    group.values.push(p95);
    performance.set(key, group);
  }
  return <details className="stageCard">
    <summary>Result analysis and export</summary>
    {!!errors.size && <div>
      <h3>Failure groups</h3>
      <ul>{[...errors].sort((a, b) => b[1] - a[1]).slice(0, 12).map(([message, count]) =>
        <li key={message}>{count} · {message.slice(0, 200)}</li>)}</ul>
    </div>}
    {quarantineCount > 0 && <p>{quarantineCount} quarantined {quarantineCount === 1 ? "attempt remains" : "attempts remain"} in result history.</p>}
    {performance.size > 0 && <div>
      <h3>p95 by run or report</h3>
      <ul>{[...performance].slice(-12).map(([key, group]) =>
        <li key={key}>{group.label} · {group.values.map(value => Number(value.toFixed(2)) + " ms").join(", ")}</li>)}</ul>
    </div>}
    {stage.file && canTest(stage.role) && runs.length > 0 && <div>
      <h3>Export run evidence</h3>
      <Picker label="Run to export" value={run} onChange={selectRun} options={runs.map(row => row.id)}
        display={id => runs.find(row => row.id === id)?.title ?? id} />
      <label className="check">
        <input type="checkbox" checked={attachments} onChange={event => includeAttachments(event.target.checked)} />
        Include original attachments
      </label>
      {attachments && <p>Review images and files for sensitive data before sharing this ZIP.</p>}
      <button type="button" disabled={!run || stage.busy} onClick={() =>
        void stage.file?.("export_evidence_bundle", { runId: run, includeAttachments: attachments })}>
        Save evidence ZIP
      </button>
    </div>}
    {!errors.size && !performance.size && runs.length === 0 && !quarantineCount && <p>Failure groups and performance measurements appear as results arrive.</p>}
  </details>;
}

export function AttemptDetails({
  stage,
  readOnly,
  showEmptyFiles,
  attempt: a,
  test,
  onDirtyChange,
}: {
  stage: StageProps;
  readOnly?: boolean;
  showEmptyFiles?: boolean;
  attempt: Attempt;
  test?: Case;
  onDirtyChange?: (dirty: boolean) => void;
}) {
  const k6 = a.k6;
  const p95 = percentile(a);
  const [editing, edit] = useState(false);
  const [reason, setReason] = useState("");
  const [text, setText] = useState("");
  const [triage, setTriage] = useState("");
  const [quarantine, setQuarantine] = useState("");
  const editable = !readOnly && canTest(stage.role);
  const triageable = origin(a) === "OWASP ZAP" || origin(a) === "axe-core";
  function cancelEdit() {
    edit(false);
    setReason("");
    setText("");
    setTriage("");
    setQuarantine("");
    onDirtyChange?.(false);
  }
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
        showEmpty={showEmptyFiles}
        ids={a.attachments}
        disabled={stage?.busy}
        append={
          editable && executionReady(stage.w.state)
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
        {" · Build " + (a.build || "unknown (legacy)")}
        {a.caseVersion !== undefined && " · Case v" + a.caseVersion}
        {a.durationMs !== undefined && " · " + (a.durationMs / 1000) + " s"}
        {a.datasetId && " · " + (stage.w.state.catalog?.datasets?.find(d=>d.id===a.datasetId)?.title ?? "Archived data set")}
        {!attemptMatchesBuild(a, stage.w.state.build) && (a.build ? " · Other build" : " · Excluded from current build")}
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
      {a.outcomeReason && <p><b>Outcome reason</b> · {a.outcomeReason}</p>}
      {(a.environment?.name || a.environment?.title || a.environment?.device) && <p>
        {[a.environment.name ?? a.environment.title, a.environment.build, a.environment.device?.name ?? a.environment.device?.title]
          .filter(Boolean).join(" · ")}
      </p>}
      {quarantined(a) && <p><b>Quarantined</b></p>}
      {a.corrections?.map((row, index) => <div key={row.at + index}>
        <b>{row.triage || "Evidence correction"}</b>
        <p>{row.text}</p>
        <small>{row.reason} · {row.actor} · {time(row.at)}</small>
      </div>)}
      {editable && a.reportJob !== undefined && stage.file && <div>
        <button type="button" disabled={stage.busy} onClick={() => void stage.file?.("download_source_report", { id: a.reportJob })}>
          Save original report J{a.reportJob}
        </button>
        <small>Original reports may contain sensitive data.</small>
        {origin(a) === "Playwright" && <ReportArtifacts stage={stage} job={a.reportJob} />}
      </div>}
      {editable && !editing && <button type="button" disabled={stage.busy} onClick={() => edit(true)}>Add evidence correction</button>}
      {editable && editing && <form onSubmit={async event => {
        event.preventDefault();
        if (!reason.trim() || !text.trim()) return;
        if (await stage.act("evidence_correct", { id: a.id, reason, text,
          ...(triage ? { triage } : {}), ...(quarantine ? { quarantine: quarantine === "quarantine" } : {}) })) {
          cancelEdit();
        }
      }}>
        <label>Reason<input required maxLength={512} value={reason} onChange={event => { setReason(event.target.value); onDirtyChange?.(true); }} /></label>
        <label>Correction<textarea required rows={3} maxLength={4096} value={text} onChange={event => { setText(event.target.value); onDirtyChange?.(true); }} /></label>
        {triageable && <Picker label="Finding triage" clear value={triage} options={["Valid", "False positive", "Accepted"]} onChange={value => { setTriage(value); onDirtyChange?.(true); }} />}
        <Picker label="Flaky attempt" clear value={quarantine} options={["quarantine", "restore"]} onChange={value => { setQuarantine(value); onDirtyChange?.(true); }}
          display={value => value === "quarantine" ? "Quarantine" : "Remove quarantine"} />
        <footer>
          <button type="button" onClick={cancelEdit}>Cancel</button>
          <button className="primary" disabled={stage.busy || !reason.trim() || !text.trim()}>Append correction</button>
        </footer>
      </form>}
    </div>
  );
}

export function EvidencePreview({
  stage,
  attempt,
  test,
  close,
  dirty,
  onDirtyChange,
}: {
  stage: StageProps;
  attempt: Attempt;
  test?: Case;
  close: () => void;
  dirty: boolean;
  onDirtyChange: (dirty: boolean) => void;
}) {
  const procedure = stepLines(test?.steps ?? "").filter((step) => step.trim());
  const dataset = attempt.datasetId
    ? stage.w.state.catalog?.datasets?.find((row) => row.id === attempt.datasetId)?.title ?? "Archived data set"
    : "Not set";
  const device = attempt.environment?.device?.name ?? attempt.environment?.device?.title ??
    stage.w.state.catalog?.devices?.find((row) => row.id === attempt.deviceId)?.title;
  return (
    <SideEditor
      title={`Preview attempt A${attempt.id} · ${test?.title ?? "Unknown case"}`}
      busy={stage.busy}
      dirty={dirty}
      close={close}
    >
      <div className="evidencePreview">
        {dirty && <p role="status">Unsaved evidence correction. Save or cancel it before previewing another attempt.</p>}
        <h2>Attempt details</h2>
        <dl className="evidenceSummary">
          <div><dt>Result</dt><dd data-outcome={attempt.status}>{outcomes.get(attempt.status) ?? attempt.status}</dd></div>
          <div><dt>Test case</dt><dd>{code(attempt.case)} · {test?.title ?? "Unknown case"}</dd></div>
          <div><dt>Source</dt><dd>{origin(attempt)}</dd></div>
          <div><dt>Recorded</dt><dd>{time(attempt.at)}</dd></div>
          <div><dt>Build</dt><dd>{attempt.build || "Unknown build"}</dd></div>
          <div><dt>Case version</dt><dd>{attempt.caseVersion === undefined ? "Not recorded" : `v${attempt.caseVersion}`}</dd></div>
          <div><dt>Dataset</dt><dd>{dataset}</dd></div>
          <div><dt>Environment</dt><dd>{attempt.environment?.name ?? attempt.environment?.title ?? "Not recorded"}</dd></div>
          <div><dt>Device</dt><dd>{device ?? "Not recorded"}</dd></div>
          {attempt.durationMs !== undefined && <div><dt>Duration</dt><dd>{attempt.durationMs / 1000} s</dd></div>}
          {attempt.runId && <div><dt>Test run</dt><dd>{attempt.runId}</dd></div>}
          {attempt.reportJob !== undefined && <div><dt>Imported report</dt><dd>J{attempt.reportJob}</dd></div>}
        </dl>
        {!!attempt.steps?.length && <section className="evidencePreviewSteps">
          <h3>Step results</h3>
          <ol>{attempt.steps.map((step, index) => {
            const stepIndex = step.index;
            return <li key={`${stepIndex}-${index}`}>
              <strong>{procedure[stepIndex] ?? `Step ${stepIndex + 1}`}</strong>
              {test?.stepExpected?.[stepIndex] && <p>Expected · {test.stepExpected[stepIndex]}</p>}
              <p><span data-outcome={step.status}>{step.status}</span>{step.note && ` · ${step.note}`}</p>
            </li>;
          })}</ol>
        </section>}
        <section className="evidencePreviewDetails">
          <h3>Recorded evidence</h3>
          <AttemptDetails showEmptyFiles stage={stage} attempt={attempt} test={test} onDirtyChange={onDirtyChange} />
        </section>
      </div>
    </SideEditor>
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
  const [buildFilter, filterBuild] = useState("");
  const targetBuild = stage.w.state.build;
  const [latest, limit] = useState(false);
  const [selected, expand] = useState<number>();
  const [previewDirty, setPreviewDirty] = useState(false);
  const previewMode = stage.page === "Evidence";
  const [page, move] = useState(0);
  const resultsRef = useRef<HTMLDivElement>(null);
  const searchInput = useRef<HTMLInputElement>(null);
  const previewButton = useRef<HTMLButtonElement | null>(null);
  const previousSelected = useRef<number | undefined>(undefined);
  const id = useId();
  useEffect(() => {
    if (!previewMode) return;
    stage.writing(previewDirty);
    return () => stage.writing(false);
  }, [previewMode, previewDirty, stage.writing]);
  useLayoutEffect(() => {
    if (previewMode && previousSelected.current !== undefined && selected === undefined) {
      if (previewButton.current?.isConnected) previewButton.current.focus({ preventScroll: true });
      else if (searchInput.current?.isConnected) searchInput.current.focus({ preventScroll: true });
      else resultsRef.current?.focus({ preventScroll: true });
    }
    previousSelected.current = selected;
  }, [previewMode, selected]);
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
      if (buildFilter === "current" && a.build !== targetBuild) continue;
      if (buildFilter === "other" && (!a.build || a.build === targetBuild)) continue;
      if (buildFilter === "legacy" && a.build) continue;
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
          a.build,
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
  }, [attempts, byCase, source, term, latest, buildFilter, targetBuild]);
  const results = status ? rows.filter((a) => a.status === status) : rows;
  const pages = Math.ceil(results.length / pageSize);
  const current = Math.min(page, Math.max(0, pages - 1));
  const start = current * pageSize;
  function reset() {
    move(0);
    if (!previewMode || !previewDirty) expand(undefined);
    if (resultsRef.current) resultsRef.current.scrollTop = 0;
  }
  function closePreview() {
    setPreviewDirty(false);
    expand(undefined);
  }
  function clear() {
    search("");
    filter("");
    choose("");
    filterBuild("");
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
      {stage.page === "Evidence" && <EvidenceAnalysis stage={stage} attempts={attempts} />}
      <div className="reqToolbar">
        <label className="reqSearch">
          <Search />
          <input
            ref={searchInput}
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
        {targetBuild && (
          <Picker label="Filter build" clear placeholder="All builds"
            value={buildFilter} onChange={(v) => { filterBuild(v); reset(); }}
            options={["current", "other", "legacy"]}
            display={(v) => v === "current" ? "Current build" : v === "other" ? "Other builds" : "Unknown build"}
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
      <div className="evidenceFilters filterChoices" role="group" aria-label="Filter outcome">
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
        {(query || source || status || latest || buildFilter) && (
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
          <div className="scrollRegion evidenceResults" role="region" aria-label="Evidence results" tabIndex={0} ref={resultsRef}>
            <div className="evidenceLine evidenceHead scrollHeader">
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
                    type="button"
                    onClick={(event) => {
                      if (!previewMode) {
                        expand(open ? undefined : a.id);
                        return;
                      }
                      if (previewDirty && !open) return;
                      previewButton.current = event.currentTarget;
                      if (!open) expand(a.id);
                    }}
                    aria-pressed={previewMode ? open : undefined}
                    aria-expanded={previewMode ? undefined : open}
                    aria-label={previewMode ? `Preview attempt A${a.id}: ${test?.title || "Unknown case"}` : undefined}
                    aria-controls={open ? (previewMode ? `${id}-preview` : id + ":" + a.id) : undefined}
                    disabled={previewMode && previewDirty && !open}
                    title={previewDirty && !open ? "Save or cancel the evidence correction first." : undefined}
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
                      <small>{a.build || "Unknown build"}</small>
                    </span>
                    <time dateTime={a.at} title={time(a.at)}>
                      {time(a.at).slice(0, 16)}
                    </time>
                    {previewMode ? <span className="evidencePreviewAction">Preview</span> : <ChevronDown aria-hidden />}
                  </button>
                  {!previewMode && open && (
                    <div className="evidenceExpanded uiSurfaceReveal" id={id + ":" + a.id}>
                      <AttemptDetails stage={stage} attempt={a} test={test} />
                    </div>
                  )}
                </article>
              );
            })}
          </div>
          {pages > 1 && (
            <div className="evidencePager">
              <button
                disabled={!current}
                aria-label="Previous page"
                onClick={() => {
                  if (!previewMode || !previewDirty) expand(undefined);
                    if (resultsRef.current) resultsRef.current.scrollTop = 0;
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
                  if (!previewMode || !previewDirty) expand(undefined);
                    if (resultsRef.current) resultsRef.current.scrollTop = 0;
                  move(current + 1);
                }}
              >
                <ChevronRight />
              </button>
            </div>
          )}
        </>
      )}
      {previewMode && selected !== undefined && (() => {
        const attempt = attempts.find((row) => row.id === selected);
        return attempt ? <EvidencePreview
          key={attempt.id}
          stage={stage}
          attempt={attempt}
          test={byCase.get(attempt.case)}
          close={closePreview}
          dirty={previewDirty}
          onDirtyChange={setPreviewDirty}
        /> : null;
      })()}
    </div>
  );
}
