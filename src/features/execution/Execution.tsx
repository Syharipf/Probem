import { FindingFiles } from "./FindingFiles";
import { isCaseReady, isPerformance, releaseRole } from "../caseTypes";
import { TargetPicker, type EnvironmentTarget } from "../environment/TargetPicker";
import { TestRuns } from "./TestRuns";
import { numberedSteps } from "../repository/steps";
import { RunnerControls } from "./Integrations";
import { HttpClient } from "./HttpClient";
import { origin } from "./origin";
import { adapters, manualCategories } from "./adapters";
import { useState, useEffect } from "react";
import { canTest, executionReady, type StageProps } from "../stage";
import { Picker } from "../requirements/Picker";
import { caseName, Evidence } from "./Evidence";
import { Readiness, Defects } from "./Review";
import { validText } from "./validation";
import { evaluatePlanningCriteria, planningExecutionSuspended } from "../planning/criteria";
import "./execution.css";

type ReportPreview = {
  id: string;
  version: number;
  duplicate: number | null;
  rows: { key: string; statuses: string[]; caseId: number | null; attempts: number }[];
};
type ImportTarget = { key: string; caseId: number; datasetId?: string; label: string };
const contextFields: Record<string, string[]> = {
  "API Testing": ["Method & endpoint", "Response status"],
  "Security Testing": ["Control reference", "Authorized scope"],
  "Accessibility Testing": ["Success criterion", "Assistive technology"],
  "Compatibility Testing": ["Device & OS", "Browser & version"],
};

const hints: Record<string, string> = {
  "Manual Testing":
    "Actual behavior, reproduction steps and supporting evidence",
  "API Testing":
    "Method, endpoint, response status, schema checks and sanitized output",
  "Security Testing":
    "Approved control, expected protection, observed behavior and sanitized evidence",
  "Accessibility Testing":
    "Success criterion, assistive technology, steps and observed barriers",
  "Compatibility Testing":
    "Device, OS, browser version, viewport and observed differences",
};
function RecordResult({
  file,
  w: { state: s },
  page,
  act,
  busy,
  writing,
  go,
  role,
}: StageProps) {
  const cases = s.cases.filter((c) => !isPerformance(c) && isCaseReady(c));
  const [id, select] = useState("");
  const [datasetId, chooseDataset] = useState("");
  const [duration, setDuration] = useState("");
  const [outcome, setOutcome] = useState("");
  const [files, setFiles] = useState<string[]>([]);
  const [target, setTarget] = useState<EnvironmentTarget>({});
  const [reason, setReason] = useState("");
  const [text, write] = useState("");
  const [context, edit] = useState<Record<string, string>>({});
  const category = manualCategories[page] ?? page;
  const fields = contextFields[category] ?? [];
  const evidence = [
    ...fields
      .filter((f) => context[f]?.trim())
      .map((f) => f + " · " + context[f].trim()),
    text.trim(),
  ].join("\n");
  const needsReason = outcome === "blocked" || outcome === "skipped";
  const validReason = !needsReason || !!reason.trim() && new TextEncoder().encode(reason.trim()).length <= 1024;
  const valid = !!text.trim() && validText(evidence) && validReason;
  const dirty = !!(
    files.length ||
    text ||
    outcome ||
    id ||
    duration ||
    reason ||
    target.environmentId ||
    target.deviceId ||
    Object.values(context).some(Boolean)
  );
  useEffect(() => writing(dirty), [dirty, writing]);
  const current = cases.find((c) => String(c.id) === id);
  const datasets = (s.catalog?.datasets ?? []).filter(d => current?.datasetIds?.includes(d.id) && ["Ready","Used"].includes(d.status));
  const validDataset = !current?.datasetIds?.length || datasets.some(d => d.id === datasetId);
  const durationMs = duration ? Math.round(Number(duration)*1000) : undefined;
  const validDuration = durationMs === undefined || Number.isFinite(durationMs) && durationMs >= 0 && durationMs <= 86_400_000;
  const detail = s.catalog?.caseDetails?.find((d) => d.id === id);
  const reset = () => {
    setFiles([]);
    edit({});
    write("");
    setOutcome("");
    select("");
    chooseDataset("");
    setDuration("");
    setReason("");
    setTarget({});
  };
  const disabled = busy || !canTest(role);
  return cases.length ? (
    <form
      onSubmit={async (e) => {
        e.preventDefault();
        if (!current || !outcome || !valid || !validDataset || !validDuration || disabled || !executionReady(s)) return;
        if (
          await act("manual", {
            category,
            case: current.id,
            status: outcome,
            evidence,
            attachments: files,
            ...target,
            ...(needsReason ? { outcomeReason: reason.trim() } : {}),
            ...(datasetId ? { datasetId } : {}),
            ...(durationMs !== undefined ? { durationMs } : {}),
          })
        )
          reset();
      }}
    >
      <div className="execPair">
        <div>
          Test case
          <Picker
            label="Test case"
            value={id}
            options={cases.map((c) => String(c.id))}
            onChange={(v) => { select(v); chooseDataset(""); }}
            searchable
            display={(value) => {
              const c = cases.find((c) => String(c.id) === value);
              return c ? caseName(c) : value;
            }}
            disabled={disabled}
          />
        </div>
        <div>
          Outcome
          <Picker
            label="Outcome"
            value={outcome}
            onChange={setOutcome}
            options={["pass", "fail", "blocked", "skipped"]}
            disabled={disabled}
          />
        </div>
      </div>
      <TargetPicker state={s} value={target} change={setTarget} disabled={disabled} />
      {needsReason && <label>Outcome reason
        <input value={reason} onChange={event => setReason(event.target.value)} disabled={disabled} required maxLength={1024} />
      </label>}
      {current && (
        <div className="execContext">
          <small>
            REQ-{String(current.req).padStart(3, "0")} · {releaseRole(current)}
            {" · Case v" + (current.version ?? 1)}
          </small>
          {(current.preconditions || detail?.value) && <p>Preconditions · {current.preconditions || detail?.value}</p>}
          {(current.steps || detail?.notes) && (
            <p>
              Test steps{"\n"}
              {numberedSteps(current.steps || detail?.notes || "")}
            </p>
          )}
          {current.stepExpected?.some(Boolean) && <ol>{current.stepExpected.map((expected,i) => <li key={i}>{expected || "—"}</li>)}</ol>}
          {current.sharedStepIds?.map(id => s.catalog?.sharedSteps?.find(row => row.id === id)).filter(row => !!row)
            .map(row => <p key={row.id}>{row.title} · {row.notes}</p>)}
          <p>Expected · {current.expected}</p>
        </div>
      )}
      <div className="execPair">
        {!!current?.datasetIds?.length && <div>Data set
          <Picker label="Data set" value={datasetId} options={datasets.map(d=>d.id)}
            display={id=>datasets.find(d=>d.id===id)?.title ?? id}
            disabled={disabled} onChange={chooseDataset} />
          {!datasets.length && <small>No linked data set is Ready or Used.</small>}
        </div>}
        {current && <label>Duration (seconds)
          <input type="number" min="0" max="86400" step="0.001" disabled={disabled}
            value={duration} onChange={e=>setDuration(e.target.value)} />
        </label>}
      </div>
      {fields.length > 0 && (
        <div className="execPair">
          {fields.map((f) => (
            <label key={f}>
              {f}
              <input
                placeholder="Optional"
                disabled={disabled}
                value={context[f] ?? ""}
                onChange={(e) => edit({ ...context, [f]: e.target.value })}
              />
            </label>
          ))}
        </div>
      )}
      <label>
        Actual result
        <textarea
          required
          disabled={disabled}
          rows={4}
          value={text}
          onChange={(e) => write(e.target.value)}
          placeholder={hints[category]}
        />
      </label>
      <FindingFiles
        file={file}
        ids={files}
        edit={canTest(role) ? setFiles : undefined}
        disabled={disabled}
      />
      <footer>
        <small>
          {reason && !validReason
            ? "Use up to 1024 UTF-8 bytes for the outcome reason."
            : text && !validText(evidence)
            ? "Enter a result up to 4096 UTF-8 bytes."
            : "Remove credentials and personal data before saving."}
        </small>
        {dirty && (
          <button type="button" disabled={busy} onClick={reset}>
            Discard
          </button>
        )}
        <button
          className="primary"
          disabled={!current || !outcome || !valid || !validDataset || !validDuration || !executionReady(s) || disabled}
        >
          Record result
        </button>
      </footer>
    </form>
  ) : (
    <button onClick={() => go("Test Cases")}>
      Create a non-latency test case →
    </button>
  );
}

function Adapter({
  file,
  runner,
  visible,
  w: { state: s },
  page,
  act,
  busy,
  temporary,
  writing,
  go,
  role,
}: StageProps) {
  const adapter = adapters[page];
  const options = adapter.formats;
  const [format, choose] = useState(Object.keys(options)[0]);
  const [receipt, setReceipt] = useState("");
  const [reportBuild, setReportBuild] = useState("");
  const [running, setRunning] = useState(false);
  const [runId, setRunId] = useState("");
  const [target, setTarget] = useState<EnvironmentTarget>({});
  const [review, setReview] = useState<ReportPreview>();
  const [previewError, setPreviewError] = useState("");
  const [skipUnmapped, setSkipUnmapped] = useState(false);
  const [mapping, setMapping] = useState<Record<string, { caseId: number; datasetId?: string }>>({});
  useEffect(() => writing(!!receipt || running || !!review || !!runId || !!target.environmentId || !!target.deviceId),
    [receipt, running, review, runId, target, writing]);
  const latency = !!adapter.latency;
  const runs = (s.testRuns ?? []).filter(run => run.status === "Open" && run.build === s.build && run.revision === s.revision);
  const run = runs.find(row => row.id === runId);
  const cases = s.cases.filter(
    (c) =>
      isCaseReady(c) && isPerformance(c) === latency &&
      (!adapter.key || c.key === adapter.key) &&
      (!runId || run?.assignments.some(row => row.caseId === c.id)),
  );
  const blocked =
    busy || !executionReady(s) || temporary || !canTest(role) || !cases.length;
  const buildMatches = !s.build || reportBuild.trim() === s.build;
  const context = { ...target, ...(runId ? { runId } : {}) };
  const matches = review?.rows.filter(row => cases.some(c => c.id === row.caseId) || mapping[row.key]).length ?? 0;
  const targets = cases.flatMap<ImportTarget>(c => c.datasetIds?.length
    ? c.datasetIds.map(datasetId => ({ key: c.id + "::" + datasetId, caseId: c.id, datasetId, label: caseName(c) + " · " + datasetId }))
    : [{ key: String(c.id), caseId: c.id, datasetId: undefined, label: caseName(c) }]);
  return (
    <>
      {temporary && (
        <p>Open a local project in the desktop app to use this integration.</p>
      )}
      <p>{adapter.help}</p>
      {adapter.key && (
        <p>
          Mapping key <code>{adapter.key}</code> ·{" "}
          {latency ? "Latency" : "Mandatory or Optional"}
        </p>
      )}
      {cases.length ? (
        <details>
          <summary>{cases.length} eligible case mappings</summary>
          {cases.map((c) => (
            <p key={c.id}>
              {caseName(c)} · {c.key}
            </p>
          ))}
        </details>
      ) : (
        <button onClick={() => go("Test Cases")}>
          Create a {latency ? "latency" : "non-latency"} case →
        </button>
      )}
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          if (blocked || !buildMatches || !validText(receipt)) return;
          if (!review) {
            setPreviewError("");
            try {
              const preview = await file?.<ReportPreview>("import_preview", { format });
              if (preview) setReview(preview);
            } catch (error) {
              setPreviewError(String(error));
            }
            return;
          }
          if (review.duplicate === null && matches && (matches === review.rows.length || skipUnmapped) && await act("import", {
            ...context, previewId: review.id, format, receipt: receipt.trim(), mapping, skipUnmapped,
            ...(s.build ? { reportBuild: reportBuild.trim() } : {}),
          })) {
            setReview(undefined);
            setMapping({});
            setSkipUnmapped(false);
            setReceipt("");
            setReportBuild("");
          }
        }}
      >
        {!!runs.length && <div>Test run
          <Picker label="Test run for report" clear placeholder="No test run" value={runId} options={runs.map(run => run.id)}
            display={id => runs.find(run => run.id === id)?.title ?? id}
            disabled={busy || !!review || running} onChange={setRunId} />
        </div>}
        <TargetPicker state={s} value={target} change={setTarget} disabled={blocked || running} />
        <div className="execPair">
          <div>
            Report format
            <Picker
              label="Report format"
              value={format}
              options={Object.keys(options)}
              display={(v) => options[v]}
              onChange={choose}
              disabled={blocked || !!review}
            />
          </div>
          <label>
            Receipt key
            <input
              required
              disabled={busy || temporary || !canTest(role)}
              value={receipt}
              onChange={(e) => setReceipt(e.target.value)}
              placeholder="Unique key for this report"
            />
          </label>
        </div>
        {s.build && <label>
          Build used to generate the report
          <input required disabled={blocked} value={reportBuild}
            onChange={e=>setReportBuild(e.target.value)} placeholder={s.build} />
          {!buildMatches && reportBuild.trim() && <small role="alert">Target build is {s.build}.</small>}
        </label>}
        {previewError && <p role="alert">{previewError}</p>}
        {review && <section className="stageCard" aria-label="Import preview">
          <h2>Import preview</h2>
          <p>{matches} mapped · {review.rows.length - matches} unmatched · {review.rows.filter(row => row.attempts > 1).length} with retries</p>
          {review.duplicate !== null && <p role="alert">This report was already imported in job J{review.duplicate}.</p>}
          <ul>
            {review.rows.map(row => {
              const matched = cases.find(c => c.id === row.caseId);
              const selected = mapping[row.key];
              return <li key={row.key}>
                <div><code>{row.key}</code> · {row.statuses.join(", ")} · {matched ? caseName(matched) : selected ? "Manually mapped" : "Unmatched"}</div>
                {!matched && <Picker label={"Map " + row.key} clear searchable value={selected ? selected.caseId + (selected.datasetId ? "::" + selected.datasetId : "") : ""}
                  options={targets.map(target => target.key)}
                  display={key => targets.find(target => target.key === key)?.label ?? key}
                  disabled={blocked || review.duplicate !== null} onChange={key => {
                    const target = targets.find(entry => entry.key === key);
                    setMapping(previous => {
                      const next = { ...previous };
                      if (target) next[row.key] = { caseId: target.caseId, datasetId: target.datasetId };
                      else delete next[row.key];
                      return next;
                    });
                  }} />}
              </li>;
            })}
          </ul>
          {!!matches && matches < review.rows.length && <label className="check">
            <input type="checkbox" checked={skipUnmapped} disabled={blocked} onChange={event => setSkipUnmapped(event.target.checked)} />
            Skip unmatched report entries
          </label>}
        </section>}
        <footer>
          <small>
            UTF-8 · 4 MiB maximum · Reuse keys only for identical reports
          </small>
          {review && <button type="button" disabled={busy} onClick={() => { setReview(undefined); setMapping({}); setSkipUnmapped(false); }}>Choose a different report</button>}
          {receipt && !review && (
            <button
              type="button"
              disabled={busy}
              onClick={() => setReceipt("")}
            >
              Clear
            </button>
          )}
          <button className="primary" disabled={blocked || !file || !validText(receipt) || !buildMatches ||
            !!review && (review.version !== s.version || review.duplicate !== null || !matches ||
              matches !== review.rows.length && !skipUnmapped)}>
            {review ? "Import mapped results" : "Choose and preview report"}
          </button>
        </footer>
      </form>
      {adapter.profile &&
        (runner ? (
          <RunnerControls
            runner={runner}
            visible={visible}
            page={page}
            act={act}
            go={go}
            running={running}
            setRunning={setRunning}
            blocked={blocked}
            context={context}
            mappingKeys={targets.map(row => {
              const test = cases.find(c => c.id === row.caseId)!;
              return { key: row.datasetId ? test.key + "::" + row.datasetId : test.key, label: row.label };
            })}
          />
        ) : (
          <footer>
            <button disabled>Run {page}</button>
          </footer>
        ))}
    </>
  );
}

export function Execution(props: StageProps) {
  const {
    w: { state: s },
    page,
    go,
    temporary,
    role,
  } = props;
  const recording =
    page !== "Readiness" && page !== "Evidence" && page !== "Defects";
  const criteria = evaluatePlanningCriteria(s);
  const pendingEntry = criteria.filter(c => c.row.phase === "Entry" && !c.satisfied);
  const suspended = planningExecutionSuspended(s);
  const recordingProps = { ...props, busy: props.busy || suspended };
  return (
    <section className="execPage">
      <div className="reqHeader">
        <h1>{page}</h1>
        {page !== "Readiness" && (
          <button onClick={() => go("Readiness")}>
            {s.ready ? "Ready" : executionReady(s) ? "Readiness override" : "Confirm readiness"} →
          </button>
        )}
      </div>
      <div className="contextLine">
        Revision {s.revision}
        {s.build ? " · " + s.build : ""}
        {temporary ? " · Session only" : ""}
      </div>
      {recording && (!executionReady(s) || !canTest(role)) && (
        <p>
          {!canTest(role)
            ? "A Tester or QA Lead session is required to record results."
            : "Confirm the environment in Readiness before saving results."}
        </p>
      )}
      {recording && (pendingEntry.length > 0 || suspended) && (
        <div className="stageCard" role="status">
          {suspended && <p><strong>Testing suspended.</strong> Review the suspend and resume criteria before recording or running tests.</p>}
          {pendingEntry.length > 0 && <>
            <strong>{pendingEntry.length} entry {pendingEntry.length === 1 ? "criterion" : "criteria"} pending</strong>
            {pendingEntry.map(c => <p key={c.index}>{c.row.title} · {c.status}{c.actual !== undefined ? " · Actual " + Number(c.actual.toFixed(2)) : ""}</p>)}
          </>}
          <button onClick={() => go("Entry & Exit Criteria")}>Review planning criteria</button>
        </div>
      )}
      {page === "Readiness" ? (
        <Readiness {...props} />
      ) : page === "Defects" ? (
        <Defects {...props} />
      ) : page === "Evidence" ? (
        <Evidence stage={props} cases={s.cases} attempts={s.attempts} />
      ) : page === "Test Runs" ? (
        <TestRuns {...recordingProps} />
      ) : (
        <>
          {page === "HTTP Client" ? (
            !temporary && role === "personal" ? (
              <HttpClient {...recordingProps} />
            ) : (
              <p>
                Open a personal desktop project to send a local request.{" "}
                <button onClick={() => go("Manual API")}>
                  Record a manual result
                </button>
              </p>
            )
          ) : adapters[page] ? (
            <Adapter {...recordingProps} />
          ) : (
            <RecordResult {...recordingProps} />
          )}
          <h2>Result history</h2>
          <Evidence
            stage={props}
            cases={s.cases}
            attempts={s.attempts.filter((a) => origin(a) === page)}
          />
        </>
      )}
    </section>
  );
}
