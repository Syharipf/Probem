import { SideEditor } from "../SideEditor";
import { FindingFiles } from "./FindingFiles";
import { useState, useEffect } from "react";
import { canTest, canApprove, executionReady, type StageProps } from "../stage";
import { Picker } from "../requirements/Picker";
import { AttemptDetails, caseName } from "./Evidence";
import { validText } from "./validation";
import { evaluatePlanningCriteria, planningExecutionSuspended } from "../planning/criteria";
import { DefectControls, DefectDetails, defectFields, defectPayload, validDefectFields } from "./DefectDetails";
import { defectAge, defectId, failureDraft, latestFailures, similarDefects } from "./defectModel";
import { ReadinessTools } from "../environment/ReadinessTools";

const checks = {
  build: "Build verified",
  access: "Access verified",
  data: "Test data prepared",
  target: "Target approved",
  plugins: "Adapters verified",
};
export function Readiness(props: StageProps) {
  const { w: { state: s }, role, busy, act, writing, temporary, go, guarded } = props;
  const [values, set] = useState<Record<string, boolean>>({});
  const [confirmRevision, confirm] = useState(false);
  const [reason, write] = useState("");
  const dirty = !!reason || Object.values(values).some(Boolean);
  useEffect(() => writing(dirty), [dirty, writing]);
  const lead = canApprove(role);
  const canInvalidate = lead || canTest(role);
  const personal = role === "personal";
  const readyEnabled = lead && (personal || s.approved);
  const reset = () => {
    set({});
    write("");
  };
  return (
    <>
      <section className="stageCard">
        <h2>Baseline · {s.approved ? "Approved" : "Draft"}</h2>
        <p>
          {s.plan ||
            "Record the plan and target build in Scope & Objectives before baseline approval."}
        </p>
        <p>
          {s.cases.length} cases ·{" "}
          {s.cases.filter((c) => c.gate === "mandatory").length} mandatory ·{" "}
          {
            s.requirements.filter(
              (r) => !r.archived && !s.cases.some((c) => c.req === r.id),
            ).length
          }{" "}
          unmapped requirements
        </p>
        {s.approved ? (
          <footer>
            {confirmRevision && (
              <>
                <small>
                  A new revision removes attempts from the active view and
                  resets readiness.
                </small>
                <button disabled={busy} onClick={() => confirm(false)}>
                  Cancel
                </button>
              </>
            )}
            <button
              disabled={busy || guarded || dirty || !canTest(role) || temporary}
              onClick={() =>
                confirmRevision ? void act("revise") : confirm(true)
              }
            >
              {confirmRevision ? "Confirm revision" : "Start revision"}
            </button>
          </footer>
        ) : (
          <>
            <p>
              {personal
                ? "Personal projects can confirm readiness independently. "
                : ""}
              Approval requires a plan, build, all active requirements mapped,
              resolved questions and a mandatory case.
            </p>
            <footer>
              <button onClick={() => go("Scope & Objectives")}>
                Review scope
              </button>
              <button onClick={() => go("Traceability")}>Traceability</button>
              <button
                disabled={temporary || busy || !lead || guarded || dirty}
                onClick={() => act("approve")}
              >
                Approve baseline
              </button>
            </footer>
          </>
        )}
      </section>
      <section className="stageCard">
        <h2>Environment · {s.ready ? "Ready" : "Pending"}</h2>
        {!s.ready && s.invalidated && (
          <p>Readiness invalidated · {s.invalidated}</p>
        )}
        {!s.ready && !readyEnabled && (
          <p>QA lead approval and confirmation required.</p>
        )}
        {evaluatePlanningCriteria(s)
          .filter((c) => c.row.phase === "Entry" || c.row.phase === "Suspend" || c.row.phase === "Resume")
          .map((c) => (
            <p key={c.index}>
              {c.row.phase} · {c.row.title} · {c.status}
              {c.actual !== undefined && " · Actual " + Number(c.actual.toFixed(2))}
            </p>
          ))}
        {planningExecutionSuspended(s) && <p role="status">Testing suspended by Planning criteria.</p>}
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (busy || !canInvalidate) return;
            if (
              s.ready
                ? validText(reason) &&
                  (await act("invalidate", { reason: reason.trim() }))
                : readyEnabled &&
                  Object.keys(checks).every((key) => values[key]) &&
                  (await act("ready", values))
            )
              reset();
          }}
        >
          {s.ready ? (
            <label>
              Reason for invalidating readiness
              <input
                required
                value={reason}
                onChange={(e) => write(e.target.value)}
                disabled={busy || !canInvalidate}
              />
            </label>
          ) : (
            Object.entries(checks).map(([key, label]) => (
              <label key={key} className="execCheck">
                <input
                  type="checkbox"
                  disabled={busy || !readyEnabled}
                  checked={!!values[key]}
                  onChange={(e) => set({ ...values, [key]: e.target.checked })}
                />
                {label}
              </label>
            ))
          )}
          <footer>
            {dirty && (
              <button type="button" disabled={busy} onClick={reset}>
                Discard
              </button>
            )}
            <button
              className="primary"
              disabled={
                busy ||
                (s.ready
                  ? !canInvalidate || !validText(reason)
                  : !readyEnabled ||
                    !Object.keys(checks).every((key) => values[key]))
              }
            >
              {s.ready ? "Invalidate readiness" : "Confirm readiness"}
            </button>
          </footer>
        </form>
      </section>
      <ReadinessTools {...props} />
    </>
  );
}

const steps: Record<string, string> = {
  open: "Triage",
  reopened: "Triage",
  triaged: "Start fix",
  fixing: "Mark ready for retest",
};
export function Defects(props: StageProps) {
  const {
    file,
    w: { state: s },
    role,
    busy,
    act,
    writing,
  } = props;
  const [files, setFiles] = useState<string[]>([]);
  const [adding, openForm] = useState(false);
  const [reproduction, describe] = useState("");
  const [query, search] = useState("");
  const [view, show] = useState<"all" | "retest" | "known">("all");
  const failures = latestFailures(s.attempts);
  const [id, pick] = useState("");
  const [title, write] = useState("");
  const [metadata, edit] = useState(defectFields);
  const valid =
    (!reproduction.trim() || validText(reproduction)) &&
    validText(title) &&
    validDefectFields(metadata);
  const dirty =
    !!files.length ||
    !!reproduction ||
    !!title ||
    !!id ||
    !!metadata.owner || !!metadata.severity || !!metadata.priority ||
    !!metadata.caseIds.length || metadata.knownIssue ||
    !!metadata.workaround || metadata.foundInProduction;
  useEffect(() => writing(dirty), [dirty, writing]);
  const reset = () => {
    openForm(false);
    setFiles([]);
    describe("");
    write("");
    pick("");
    edit(defectFields());
  };
  const issue = failures.find((a) => String(a.id) === id);
  const blocked = busy || !executionReady(s) || !canTest(role);
  function chooseFailure(value: string) {
    pick(value);
    const attempt = failures.find(attempt => String(attempt.id) === value);
    if (!attempt) return;
    const draft = failureDraft(attempt, s.cases.find(test => test.id === attempt.case));
    const previous = issue && failureDraft(issue, s.cases.find(test => test.id === issue.case));
    if (!title.trim() || title === previous?.title) write(draft.title);
    if (!reproduction.trim() || reproduction === previous?.reproduction) describe(draft.reproduction);
    edit({ ...metadata, caseIds: metadata.caseIds.filter(id => id !== attempt.case) });
  }
  const similar = adding && title.trim() ? similarDefects(title, s.defects) : [];
  const currentRevision = (defect: typeof s.defects[number]) => !defect.revision || defect.revision === s.revision;
  const retestQueue = s.defects.filter(d => d.status === "ready-for-retest");
  const knownIssues = s.defects.filter(d => d.knownIssue && d.status !== "closed");
  const label = (id: number) => {
    const c = s.cases.find((c) => c.id === id);
    return c ? caseName(c) : "Case " + id;
  };
  const filtered = [...s.defects]
    .reverse()
    .filter(d => view === "all" || (view === "retest" ? retestQueue.includes(d) : knownIssues.includes(d)))
    .filter((d) =>
      [
        defectId(d.id),
        d.title,
        d.owner,
        d.severity,
        d.priority,
        d.status.replaceAll("-", " "),
        d.reproduction,
        d.workaround,
      ].some((t) => t?.toLowerCase().includes(query.trim().toLowerCase())),
    );
  return (
    <>
      {!canTest(role) ? (
        <p>
          {role === "developer"
            ? "Update the defect status through Ready for retest. A tester records the result."
            : "Testers and QA leads can log defects and record retest results."}
        </p>
      ) : adding ? (
        <SideEditor title="Log a defect" busy={busy} close={reset}>
          <form
            className="stageCard findingForm"
            onSubmit={async (e) => {
              e.preventDefault();
              if (
                !blocked &&
                issue &&
                valid &&
                (await act("defect", {
                  attempt: issue.id,
                  attachments: files,
                  reproduction: reproduction.trim() || undefined,
                  title: title.trim(),
                  ...defectPayload(metadata),
                }))
              )
                reset();
            }}
          >
            <div className="execPair">
              <div>
                Latest failure
                <Picker
                  label="Latest failure"
                  value={id}
                  options={failures.map((a) => String(a.id))}
                  onChange={chooseFailure}
                  searchable
                  disabled={busy || !canTest(role)}
                  display={(v) => {
                    const a = failures.find((row) => String(row.id) === v);
                    return a
                      ? [
                        "A" + v,
                        label(a.case),
                        s.catalog?.datasets?.find(row => row.id === a.datasetId)?.title ?? a.datasetId,
                        a.environment?.name ?? a.environment?.title,
                        s.catalog?.devices?.find(row => row.id === a.deviceId)?.title ?? a.deviceId,
                      ].filter(Boolean).join(" · ")
                      : "Choose a current failure";
                  }}
                />
              </div>
              <label>
                Defect summary
                <input
                  placeholder="What went wrong?"
                  required
                  value={title}
                  onChange={(e) => write(e.target.value)}
                  disabled={busy || !canTest(role)}
                />
              </label>
            </div>
            {!!similar.length && <div className="execContext" role="status">
              <b>Similar open defects</b>
              <ul>{similar.map(defect => <li key={defect.id}>{defectId(defect.id)} · {defect.title}</li>)}</ul>
            </div>}
            <DefectControls value={metadata} change={edit} cases={s.cases} primary={issue?.case} disabled={busy} />
            {issue && (
              <div className="failureContext">
                <AttemptDetails
                  stage={props}
                  readOnly
                  attempt={issue}
                  test={s.cases.find((c) => c.id === issue.case)}
                />
              </div>
            )}
            <label>
              Steps to reproduce (optional)
              <textarea
                rows={3}
                value={reproduction}
                disabled={busy}
                onChange={(e) => describe(e.target.value)}
                placeholder={
                  "1. Open the sign-in page\n2. Enter valid credentials\n3. Select Sign in"
                }
              />
            </label>
            {reproduction.trim() && !validText(reproduction) && (
              <small role="alert">Use up to 4096 UTF-8 bytes.</small>
            )}
            <FindingFiles
              file={file}
              ids={files}
              edit={setFiles}
              disabled={busy}
            />
            <footer>
              {dirty && (
                <button type="button" onClick={reset} disabled={busy}>
                  Discard
                </button>
              )}
              <button
                className="primary"
                disabled={blocked || !issue || !valid}
              >
                Log defect
              </button>
            </footer>
          </form>
        </SideEditor>
      ) : failures.length ? null : (
        <p>Log a defect when the latest result for a case is a failure.</p>
      )}
      <section className="stageCard">
        <div className="reqToolbar">
          <h2>Defects · {s.defects.length}</h2>
          {!!s.defects.length && (
            <input
              className="defectSearch"
              type="search"
              aria-label="Search defects"
              placeholder="Search ID, summary, owner or status…"
              value={query}
              onChange={(e) => search(e.target.value)}
            />
          )}
          {canTest(role) && failures.length > 0 && (
            <button
              className="primary"
              disabled={busy || adding}
              onClick={() => {
                openForm(true);
                if (failures.length === 1) chooseFailure(String(failures[0].id));
              }}
            >
              Log defect
            </button>
          )}
        </div>
        {!!s.defects.length && <div className="defectFilters filterChoices" role="group" aria-label="Filter defects">
          <button aria-pressed={view === "all"} onClick={() => show("all")}>All</button>
          <button aria-pressed={view === "retest"} onClick={() => show("retest")}>Ready for retest ({retestQueue.length})</button>
          <button aria-pressed={view === "known"} onClick={() => show("known")}>Known issues ({knownIssues.length})</button>
        </div>}
        {!s.defects.length && <p>No defects recorded yet.</p>}
        {filtered.length === 0 && !!s.defects.length && (
          <p>
            No matching defects.{" "}
            <button onClick={() => { search(""); show("all"); }}>Clear filters</button>
          </p>
        )}
        {!!filtered.length && <div className="scrollRegion defectList" role="region" aria-label="Defect results" tabIndex={0}>{filtered.map((d) => {
          const current = currentRevision(d);
          const age = defectAge(d);
          const reopens = d.history?.filter(event => event.status === "reopened").length ?? 0;
          const attempt = current
            ? s.attempts.find((a) => a.id === d.attempt)
            : undefined;
          const test = current
            ? s.cases.find((c) => c.id === d.case)
            : undefined;
          const retest = current
            ? s.attempts.find((a) => a.id === d.retest)
            : undefined;
          return (
            <details className="defectRow" key={d.id}>
              <summary>
                <div>
                  <small>
                    {defectId(d.id)} · A{d.attempt} ·
                    Revision {d.revision ?? s.revision}
                  </small>
                  <b>{d.title}</b>
                  <small>{current ? label(d.case) : "Case " + d.case}
                    {age !== null && ` · ${d.status === "closed" ? "Closed after" : "Open"} ${age} d`}{reopens > 0 && ` · Reopened ${reopens}`}
                  </small>
                </div>
                <span>{d.owner || "Unassigned"}</span>
                <span
                  data-outcome={
                    d.severity === "Critical" || d.severity === "High"
                      ? "fail"
                      : undefined
                  }
                >
                  {d.severity || "Unrated"}
                  {d.priority && <small>Priority {d.priority}</small>}
                </span>
                <strong
                  data-outcome={d.status === "closed" ? "pass" : "blocked"}
                >
                  {d.status.replaceAll("-", " ")}
                </strong>
                <span aria-hidden="true" className="defectArrow">
                  ⌄
                </span>
              </summary>
              {d.reproduction && (
                <div className="execContext">
                  <b>Steps to reproduce</b>
                  <p>{d.reproduction}</p>
                </div>
              )}
              <DefectDetails defect={d} cases={s.cases} label={current ? label : id => `Case ${id}`} editable={current && canTest(role)} busy={busy} act={act} />
              <FindingFiles
                file={file}
                ids={d.attachments}
                disabled={busy}
                append={
                  current && canTest(role) && executionReady(s)
                    ? (id) =>
                        act("finding_files", {
                          kind: "defect",
                          id: d.id,
                          attachments: [id],
                        })
                    : undefined
                }
              />
              {attempt && (
                <>
                  <h3>Original failure</h3>
                  <AttemptDetails
                    stage={props}
                    readOnly
                    attempt={attempt}
                    test={test}
                  />
                </>
              )}
              {!current && (
                <p>
                  Open revision {d.revision} to view the original test result.
                </p>
              )}
              {retest && (
                <>
                  <h3>Retest · {retest.status}</h3>
                  <AttemptDetails
                    stage={props}
                    readOnly
                    attempt={retest}
                    test={test}
                  />
                </>
              )}
              {steps[d.status] ? (
                <button
                  className="primary"
                  disabled={
                    busy || !executionReady(s) || (!canTest(role) && role !== "developer")
                  }
                  onClick={() => act("transition", { id: d.id })}
                >
                  {steps[d.status]}
                </button>
              ) : (
                d.status === "ready-for-retest" && (
                  <p>
                    A tester must record a new result. A pass closes the defect.
                    Other outcomes reopen it.
                  </p>
                )
              )}
            </details>
          );
        })}</div>}
      </section>
    </>
  );
}
