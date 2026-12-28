import { NextStep } from "../NextStep";
import { useEffect, useMemo, useState } from "react";
import type { Case, Payload } from "../../workspace";
import { SideEditor } from "../SideEditor";
import { isCaseReady, isPerformance } from "../caseTypes";
import { TargetPicker, type EnvironmentTarget } from "../environment/TargetPicker";
import { Picker } from "../requirements/Picker";
import { stepLines } from "../repository/steps";
import { canTest, executionReady, type StageProps } from "../stage";
import { planningExecutionSuspended } from "../planning/criteria";
import { AttemptDetails, caseName } from "./Evidence";
import { FindingFiles } from "./FindingFiles";
import { compareRuns, getRunCases, outcomeForSteps, type Assignment, type RunStep, type TestRun } from "./runResults";
import { validText } from "./validation";
import "./test-runs.css";

const byteLength = (value: string) => new TextEncoder().encode(value.trim()).length;
const outcomes = ["pass", "fail", "blocked", "skipped"] as const;

function RunEditor({ props, run, close, choose }: {
  props: StageProps;
  run?: TestRun;
  close: () => void;
  choose: (id: string) => void;
}) {
  const { w: { state }, busy, act } = props;
  const [title, rename] = useState(run?.title ?? "");
  const [query, search] = useState("");
  const [assignments, setAssignments] = useState<Assignment[]>(run?.assignments ?? []);
  const selected = new Map(assignments.map(row => [row.caseId, row]));
  const visible = state.cases.filter(test => caseName(test).toLowerCase().includes(query.trim().toLowerCase()));
  const invalid = !title.trim() || byteLength(title) > 256 || !assignments.length ||
    assignments.length > 200 || assignments.some(row => byteLength(row.tester ?? "") > 256);
  return <SideEditor title={run ? "Assign test cases" : "Create test run"} busy={busy} close={close}>
    <form className="runFields" onSubmit={async event => {
      event.preventDefault();
      if (busy || invalid) return;
      const payload = { assignments: assignments.map(row => ({ ...row, tester: row.tester?.trim() || undefined })) };
      if (await act(run ? "run_update" : "run_create", run
        ? { runId: run.id, ...payload }
        : { title: title.trim(), ...payload })) {
        if (run) choose(run.id);
        close();
      }
    }}>
      {!run && <label>Run name <input required value={title} onChange={e => rename(e.target.value)} maxLength={256} /></label>}
      <p>Build {run?.build || state.build} · {selected.size} cases assigned</p>
      <label>Find cases <input type="search" value={query} onChange={e => search(e.target.value)} /></label>
      <div className="runAssignments">
        {visible.map(test => {
          const row = selected.get(test.id);
          const used = !!run && (run.drafts?.some(draft => draft.caseId === test.id) ||
            state.attempts.some(a => a.runId === run.id && a.case === test.id));
          return <div key={test.id} className="runAssignment">
            <label>
              <input type="checkbox" checked={!!row} disabled={busy || used || (!row && selected.size >= 200)} onChange={e =>
                setAssignments(e.target.checked ? [...assignments, { caseId: test.id, tester: test.owner }] :
                  assignments.filter(entry => entry.caseId !== test.id))} /> {caseName(test)}
            </label>
            {row && <label>Tester for TC-{test.id}
              <input value={row.tester ?? ""} maxLength={256} disabled={busy} onChange={e =>
                setAssignments(assignments.map(entry => entry === row ? { ...entry, tester: e.target.value } : entry))} />
            </label>}
          </div>;
        })}
      </div>
      <footer><button className="primary" disabled={busy || invalid}>{run ? "Save assignments" : "Create run"}</button></footer>
    </form>
  </SideEditor>;
}

function Capture({ props, run, test, dataset, finish, writingDraft }: {
  props: StageProps;
  run: TestRun;
  test: Case;
  dataset?: string;
  finish: () => void;
  writingDraft: (dirty: boolean) => void;
}) {
  const { w: { state }, act, file, busy, writing } = props;
  const draft = run.drafts?.find(row => row.caseId === test.id && row.datasetId === dataset);
  const matches = draft?.caseVersion === (test.version ?? 1);
  const [steps, updateSteps] = useState<RunStep[]>(matches ? draft?.steps ?? [] : []);
  const [reason, setReason] = useState(matches ? draft?.outcomeReason ?? "" : "");
  const [evidence, setEvidence] = useState(matches ? draft?.evidence ?? "" : "");
  const [outcome, setOutcome] = useState<RunStep["status"] | "">(matches ? draft?.status ?? "" : "");
  const [attachments, setFiles] = useState<string[]>(matches ? draft?.attachments ?? [] : []);
  const [pasteBusy, waitPaste] = useState(false);
  const [message, notice] = useState("");
  const [target, setTarget] = useState<EnvironmentTarget>(matches ? { environmentId: draft?.environmentId, deviceId: draft?.deviceId } : {});
  const legacy = state.catalog?.caseDetails?.find(row => row.id === String(test.id));
  const procedure = stepLines(test.steps ?? legacy?.notes ?? "").map(line => line.trim()).filter(Boolean);
  const derived = outcomeForSteps(steps);
  const result = derived && derived !== "pass" ? derived : outcome || (steps.length === procedure.length ? derived : undefined);
  const blocked = busy || pasteBusy || !executionReady(state) || planningExecutionSuspended(state);
  const hasDraft = !!(steps.length || evidence.trim() || reason.trim() || outcome || attachments.length || target.environmentId || target.deviceId);
  const snapshot = JSON.stringify(draftData());
  const [saved, setSaved] = useState(snapshot);
  const dirty = hasDraft && saved !== snapshot;
  useEffect(() => {
    writing(dirty);
    writingDraft(dirty);
    return () => {
      writing(false);
      writingDraft(false);
    };
  }, [dirty, writing, writingDraft]);
  const stepIssue = steps.some(step => byteLength(step.note ?? "") > 1024);
  const draftTooLarge = stepIssue || byteLength(evidence) > 4096 || byteLength(reason) > 1024;
  function mark(index: number, status: RunStep["status"] | "", note?: string) {
    const others = steps.filter(step => step.index !== index);
    if (status) others.push({ index, status, note: note ?? steps.find(row => row.index === index)?.note });
    updateSteps(others.sort((a,b) => a.index - b.index));
  }
  function hasReason() {
    return result !== "blocked" && result !== "skipped" || !!reason.trim() && byteLength(reason) <= 1024;
  }
  function draftData(): Payload {
    return { runId: run.id, case: test.id, caseVersion: test.version ?? 1, datasetId: dataset,
      ...target, evidence: evidence.trim() || undefined, status: result || undefined,
      outcomeReason: reason.trim() || undefined, attachments,
      steps: steps.map(row => ({ ...row, note: row.note?.trim() || undefined })) };
  }
  async function paste(event: React.ClipboardEvent) {
    const images = [...event.clipboardData.files].filter(file => file.type === "image/png");
    if (!images.length || !file || blocked) return;
    event.preventDefault();
    if (images[0].size > 10 * 1024 * 1024 || attachments.length >= 50) {
      notice("Paste one PNG up to 10 MiB. A result supports 50 files.");
      return;
    }
    waitPaste(true);
    notice("");
    try {
      const contents = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onerror = () => reject(new Error("Could not read the screenshot."));
        reader.onload = () => resolve(String(reader.result).split(",").at(-1) ?? "");
        reader.readAsDataURL(images[0]);
      });
      const id = await file<string>("paste_evidence", { contents });
      if (id) setFiles(ids => [...ids, id]);
    } catch (error) {
      notice(String(error));
    } finally {
      waitPaste(false);
    }
  }
  return <section className="runCapture stageCard">
    <h3>{caseName(test)}</h3>
    <p>Procedure version {test.version ?? 1}</p>
    {draft && !matches && <p role="status">Saved step draft belongs to an older procedure. Check the current steps before continuing.</p>}
    {test.preconditions || legacy?.value ? <p className="runText">{test.preconditions ?? legacy?.value}</p> : null}
    <form className="runFields" onPaste={event => void paste(event)} onSubmit={async event => {
      event.preventDefault();
      if (!result || !validText(evidence) || !hasReason() || stepIssue || blocked) return;
      if (await act("manual", { ...draftData(), category: "Manual Testing" })) finish();
    }}>
      {!!procedure.length && <p><kbd>1</kbd> Pass · <kbd>2</kbd> Fail · <kbd>3</kbd> Blocked · <kbd>4</kbd> Skipped while a step outcome is focused.</p>}
      <ol className="runProcedure">
        {procedure.map((text, index) => {
          const step = steps.find(row => row.index === index);
          return <li key={index}>
            <strong>{text}</strong>
            {test.stepExpected?.[index] && <p>Expected · {test.stepExpected[index]}</p>}
            <div className="execPair">
              <label>Step {index + 1} outcome
                <select value={step?.status ?? ""} disabled={busy} onChange={e => mark(index, e.target.value as RunStep["status"] | "")}
                  onKeyDown={e => {
                    const status = outcomes[Number(e.key) - 1];
                    if (status && !e.altKey && !e.ctrlKey && !e.metaKey) {
                      e.preventDefault();
                      mark(index, status);
                    }
                  }}>
                  <option value="">Not recorded</option>
                  {outcomes.map(status => <option value={status} key={status}>{status}</option>)}
                </select>
              </label>
              <label>Step {index + 1} note
                <input value={step?.note ?? ""} disabled={busy || !step} maxLength={1024}
                  onChange={e => step && mark(index, step.status, e.target.value)} />
              </label>
            </div>
          </li>;
        })}
      </ol>
      <p className="runText">Expected · {test.expected}</p>
      <TargetPicker state={state} value={target} change={setTarget} disabled={busy} />
      <div className="execPair">
        <label>Overall outcome
          <select value={result ?? ""} disabled={busy || (!!derived && derived !== "pass")}
            onChange={e => setOutcome(e.target.value as RunStep["status"] | "")}>
            <option value="">Choose outcome</option>
            {outcomes.map(status => <option value={status} key={status}>{status}</option>)}
          </select>
        </label>
        {(result === "blocked" || result === "skipped") && <label>Reason for {result}
          <input value={reason} required maxLength={1024} disabled={busy} onChange={e => setReason(e.target.value)} />
        </label>}
      </div>
      <label>Actual result and evidence
        <textarea rows={3} value={evidence} required maxLength={4096} disabled={busy} onChange={e => setEvidence(e.target.value)} />
      </label>
      {file && <p>Paste a PNG screenshot into the evidence field to attach it.</p>}
      <FindingFiles file={file} ids={attachments} edit={setFiles} disabled={blocked} />
      {message && <p role="status">{message}</p>}
      <footer>
        <button type="button" disabled={busy || pasteBusy || draftTooLarge || !hasDraft || !dirty} onClick={async () => {
          if (await act("run_draft", draftData())) {
            setSaved(snapshot);
            notice("Case draft saved.");
          }
        }}>Save case draft</button>
        {dirty && <button type="button" disabled={busy || pasteBusy} onClick={finish}>Discard unsaved changes</button>}
        {draft && <button type="button" disabled={busy} onClick={async () => {
          if (await act("run_draft", { runId: run.id, case: test.id, datasetId: dataset, steps: [] })) {
            updateSteps([]);
            setEvidence("");
            setReason("");
            setOutcome("");
            setFiles([]);
            setTarget({});
            notice("Case draft discarded.");
          }
        }}>Discard case draft</button>}
        <button className="primary" disabled={blocked || !result || !validText(evidence) || !hasReason() || stepIssue}>Record run result</button>
      </footer>
    </form>
  </section>;
}

export function TestRuns(props: StageProps) {
  const { w: { state }, busy, act, role, go } = props;
  const runs = state.testRuns ?? [];
  const [runId, selectRun] = useState("");
  const [caseId, selectCase] = useState("");
  const [dataset, selectDataset] = useState("");
  const [comparison, compare] = useState("");
  const [editing, edit] = useState<"new" | "assign">();
  const [captureKey, nextCapture] = useState(0);
  const [captureDirty, setCaptureDirty] = useState(false);
  const run = runs.find(row => row.id === runId) ?? runs.at(-1);
  const selected = run?.assignments.find(row => String(row.caseId) === caseId);
  const test = state.cases.find(row => row.id === selected?.caseId);
  const writable = canTest(role);
  const currentRun = !!run && run.revision === state.revision && run.build === state.build;
  const active = currentRun && run.status !== "Completed";
  const rows = useMemo(() => run ? getRunCases(run,state.attempts,state.cases,run.status === "Completed" || run.revision !== state.revision) : [], [run,state.attempts,state.cases,state.revision]);
  const prior = runs.find(row => row.id === comparison && row.id !== run?.id);
  const diff = run && prior && compareRuns(getRunCases(prior,state.attempts,state.cases,true),rows);
  const count = (status: string) => rows.filter(row => row.outcome === status).length;
  const canRetry = currentRun && getRunCases({ ...run, summary: undefined }, state.attempts, state.cases)
    .some(row => row.outcome === "fail" || row.outcome === "blocked");
  const variants = (state.catalog?.datasets ?? []).filter(row => test?.datasetIds?.includes(row.id));
  const eligibleDataset = !test?.datasetIds?.length || variants.some(row => row.id === dataset && ["Ready","Used"].includes(row.status));
  function select(id: string) {
    selectRun(id);
    selectCase("");
    selectDataset("");
    compare("");
  }
  return <div className="testRuns">
    <div className="reqHeader">
      <h2>Test runs</h2>
      {writable && <button className="primary" type="button" disabled={busy || captureDirty || !state.build || !state.cases.length}
        onClick={() => edit("new")}>Create test run</button>}
    </div>
    {!state.build && <p>Set a target build in <button className="runInline" onClick={() => go("Scope & Objectives")}>Planning</button> before creating a run.</p>}
    {!runs.length && <p>No test runs yet.</p>}
    {!!run && <>
      <section className="stageCard runFields">
        <div className="execPair">
          <div>Run<Picker label="Test run" value={run.id} options={runs.map(row => row.id)}
            display={id => {
              const row = runs.find(row => row.id === id);
              return row ? `${row.title} · ${row.build} · Revision ${row.revision}` : id;
            }} onChange={select} disabled={busy || captureDirty} /></div>
          <div>Compare against<Picker label="Compare test runs" clear value={comparison} options={runs.filter(row => row.id !== run.id).map(row => row.id)}
            display={id => runs.find(row => row.id === id)?.title ?? id} onChange={compare} disabled={busy} /></div>
        </div>
        <p>{run.build} · Revision {run.revision} · {run.revision !== state.revision && "Archived · "}{run.status}{run.completedAt && " · " + new Date(run.completedAt).toLocaleString()}</p>
        {run.revision !== state.revision && !run.summary?.length && <p>Open the revision snapshot to see its recorded outcomes.</p>}
        <div className="runProgress">
          {(["pass","fail","blocked","skipped","partial","not run"]).map(status => <span key={status}>{count(status)} {status}</span>)}
        </div>
        {diff && <div className="runComparison">
          {([["New issues", diff.newIssues], ["Recovered", diff.recovered], ["Still failing or blocked", diff.remaining]] as const)
            .map(([label, items]) => <div key={label}><strong>{label} · {items.length}</strong>
              {items.map(row => <p key={row.assignment.caseId}>{row.test ? caseName(row.test) : "TC-" + row.assignment.caseId}</p>)}</div>)}
        </div>}
        {writable && <footer>
          {active && <>
            <button disabled={busy || captureDirty} onClick={() => edit("assign")}>Edit assignments</button>
            <button disabled={busy || captureDirty} onClick={() => void act("run_update", { runId: run.id, status: run.status === "Paused" ? "Open" : "Paused" })}>
              {run.status === "Paused" ? "Resume" : "Pause"}
            </button>
            <button disabled={busy || captureDirty || !!run.drafts?.length}
              onClick={() => void act("run_update", { runId: run.id, status: "Completed" })}>Complete run</button>
          </>}
          {canRetry && <button disabled={busy || captureDirty}
            onClick={async () => {
              if (await act("run_create", { title: (run.title + " · Retest").slice(0,120), retryOf: run.id })) select("");
            }}>Rerun failed or blocked cases</button>}
        </footer>}
      </section>
      <section className="stageCard runFields">
        <h3>Assignments</h3>
        <div className="runAssignments">
          {rows.map(row => <button type="button" key={row.assignment.caseId} aria-pressed={caseId === String(row.assignment.caseId)}
            disabled={busy || captureDirty} onClick={() => { selectCase(String(row.assignment.caseId)); selectDataset(""); }}>
            {row.test ? caseName(row.test) : "TC-" + row.assignment.caseId} · {row.assignment.tester || "Unassigned"} · {row.outcome}
          </button>)}
        </div>
        {!!variants.length && <div>Data set<Picker label="Run data set" value={dataset} options={variants.map(row => row.id)}
          display={id => variants.find(row => row.id === id)?.title ?? id} onChange={selectDataset} disabled={busy || captureDirty} /></div>}
        {test && !isCaseReady(test) && <p>Review and approve the test case before recording a result.</p>}
        {test && isPerformance(test) && <NextStep onClick={() => go("Performance Testing")}>Open performance adapters</NextStep>}
        {currentRun && !executionReady(state) && <NextStep onClick={() => go("Readiness")}>Review environment readiness</NextStep>}
      </section>
      {test && writable && active && run.status === "Open" && eligibleDataset && isCaseReady(test) && !isPerformance(test) &&
        <Capture key={JSON.stringify([run.id,test.id,test.version,dataset,captureKey])} props={props} run={run} test={test}
          dataset={dataset || undefined} writingDraft={setCaptureDirty} finish={() => nextCapture(captureKey + 1)} />}
      {test && rows.find(row => row.test?.id === test.id)?.attempts.map(attempt =>
        <AttemptDetails key={attempt.id} stage={props} attempt={attempt} test={test} readOnly />)}
    </>}
    {editing && <RunEditor props={props} run={editing === "assign" ? run : undefined} close={() => edit(undefined)} choose={select} />}
  </div>;
}
