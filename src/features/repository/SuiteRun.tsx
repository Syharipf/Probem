import { NextStep } from "../NextStep";
import { useState } from "react";
import type { Case } from "../../workspace";
import type { StageProps } from "../stage";
import { planningExecutionSuspended } from "../planning/criteria";
import { SideEditor } from "../SideEditor";

export function SuiteRun({
  name,
  ids,
  state,
  act,
  go,
  busy,
  close,
  canRecord,
}: {
  name: string;
  ids: number[];
  state: StageProps["w"]["state"];
  act: StageProps["act"];
  go: StageProps["go"];
  busy: boolean;
  close: () => void;
  canRecord: boolean;
}) {
  const [cursor, advance] = useState(0);
  const [evidence, write] = useState("");
  const [status, select] = useState("");
  const [datasetIndex, setDatasetIndex] = useState(0);
  const current = state.cases.find((test) => test.id === ids[cursor]);
  const variants=current?.datasetIds ?? [];
  const dataset=variants[datasetIndex];
  const datasetReady=!dataset || state.catalog?.datasets?.some(row=>row.id===dataset && ["Ready","Used"].includes(row.status));
  const detail = state.catalog?.caseDetails?.find((row) => row.id === String(current?.id));
  const suspended = planningExecutionSuspended(state);
  const blocks = current?.review && current.review !== "Ready";
  const performance = current?.testType === "performance" || current?.gate === "latency";
  function next() {
    advance(cursor + 1);
    setDatasetIndex(0);
    write("");
    select("");
  }
  return (
    <SideEditor title={"Run suite · " + name} busy={busy} close={close}>
      <div className="suiteRun">
        <p>{Math.min(cursor + 1, ids.length)} of {ids.length} cases</p>
        {cursor >= ids.length ? (
          <><p role="status">Reached the end of the suite checklist.</p><button onClick={close}>Close run</button></>
        ) : (
          <>
            {current ? <SuiteProcedure test={current} steps={current.steps || detail?.notes} preconditions={current.preconditions || detail?.value} /> : <p>Case no longer exists.</p>}
            {current && blocks && <p role="status">This case is awaiting review.</p>}
            {!state.ready && <NextStep onClick={() => go("Readiness")}>Review environment readiness</NextStep>}
            {suspended && <NextStep onClick={() => go("Entry & Exit Criteria")}>Review suspended testing</NextStep>}
            {current && performance && (
              <p>Record this performance case by importing its report in Execution. <NextStep onClick={() => go("JMeter")}>Open JMeter</NextStep></p>
            )}
            {current && !performance && !blocks && (
              <form onSubmit={async (event) => {
                event.preventDefault();
                if (busy || !canRecord || !state.ready || suspended || !status || !datasetReady || !evidence.trim()) return;
                if (await act("manual", { case: current.id, status, evidence: evidence.trim(), category: "Manual Testing", ...(dataset?{datasetId:dataset}:{}) })) {
                  if(datasetIndex+1 < variants.length) {
                    setDatasetIndex(datasetIndex+1);
                    write("");
                    select("");
                  } else next();
                }
              }}>
                {dataset && <p>Data set {datasetIndex+1}/{variants.length} · {state.catalog?.datasets?.find(row=>row.id===dataset)?.title ?? dataset}
                  {!datasetReady && " · Not ready"}</p>}
                <label>Outcome<select value={status} onChange={(event) => select(event.target.value)} required disabled={busy}>
                  <option value="">Select…</option>
                  <option value="pass">Pass</option>
                  <option value="fail">Fail</option>
                  <option value="blocked">Blocked</option>
                  <option value="skipped">Skipped</option>
                </select></label>
                <label>Actual result<textarea rows={3} value={evidence} onChange={(event) => write(event.target.value)} required maxLength={4096} disabled={busy} /></label>
                <button className="primary" disabled={busy || !canRecord || !state.ready || suspended || !status || !datasetReady || !evidence.trim() || new TextEncoder().encode(evidence).length > 4096}>Record and advance</button>
              </form>
            )}
            <button disabled={busy} onClick={next}>Continue without recording</button>
          </>
        )}
      </div>
    </SideEditor>
  );
}

function SuiteProcedure({ test, steps, preconditions }: { test: Case; steps?: string; preconditions?: string }) {
  return <section>
    <h2>{"TC-" + String(test.id).padStart(3, "0")} · {test.title}</h2>
    {preconditions && <p>{preconditions}</p>}
    {steps && <ol>{steps.split(/\r?\n/).filter(Boolean).map((step, index) => (
      <li key={index}>{step}{test.stepExpected?.[index] && <small>Expected · {test.stepExpected[index]}</small>}</li>
    ))}</ol>}
    <p>Expected · {test.expected}</p>
  </section>;
}
