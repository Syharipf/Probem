import { TestSteps } from "../repository/TestSteps";
import { stepLines } from "../repository/steps";
import { NextStep } from "../NextStep";
import { SideEditor } from "../SideEditor";
import { FindingFiles } from "./FindingFiles";
import { useState, useEffect, useLayoutEffect, useRef } from "react";
import { canTest, canApprove, executionReady, type StageProps } from "../stage";
import { Picker } from "../requirements/Picker";
import { AttemptDetails, caseName } from "./Evidence";
import { validText } from "./validation";
import { evaluatePlanningCriteria, planningExecutionSuspended } from "../planning/criteria";
import { assigneeName, type Member, DefectControls, DefectDetails, defectFields, defectPayload, validDefectFields } from "./DefectDetails";
import { defectAge, defectId, failureDraft, latestFailures, similarDefects, type Defect } from "./defectModel";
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
              <NextStep onClick={() => go("Scope & Objectives")}>Review scope</NextStep>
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

export function DefectPreview({
  members = [],
  stage,
  defect,
  current,
  label,
  close,
  dirty,
  onDirtyChange,
}: {
  members?: Member[];
  stage: StageProps;
  defect: Defect;
  current: boolean;
  label: (id: number) => string;
  close: () => void;
  dirty: boolean;
  onDirtyChange: (dirty: boolean) => void;
}) {
  const { w: { state: s }, role, busy, act, file } = stage;
  const attempt = current ? s.attempts.find((row) => row.id === defect.attempt) : undefined;
  const test = current ? s.cases.find((row) => row.id === defect.case) : undefined;
  const retest = current && defect.retest !== undefined
    ? s.attempts.find((row) => row.id === defect.retest)
    : undefined;
  const createdAt = defect.createdAt && Number.isFinite(Date.parse(defect.createdAt))
    ? new Date(defect.createdAt).toLocaleString()
    : "Not recorded";
  const editable = current && canTest(role);

  return (
    <SideEditor
      title={`Preview ${defectId(defect.id)} · ${defect.title}`}
      busy={busy}
      dirty={dirty}
      close={close}
    >
      <div className="defectPreview">
        {dirty && <p role="status">Unsaved defect detail edits. Save or cancel them before previewing another defect.</p>}
        <h2>Defect details</h2>
        <dl className="defectSummary">
          <div><dt>Status</dt><dd data-outcome={defect.status === "closed" ? "pass" : "blocked"}>{defect.status.replaceAll("-", " ")}</dd></div>
          <div><dt>Severity</dt><dd>{defect.severity || "Unrated"}</dd></div>
          <div><dt>Priority</dt><dd>{defect.priority || "Not set"}</dd></div>
          {(members.length > 0 || defect.assigneeId) && <div><dt>Assigned to</dt><dd>{assigneeName(members, defect.assigneeId)}</dd></div>}
          <div><dt>Owner</dt><dd>{defect.owner || "Unassigned"}</dd></div>
          <div><dt>Primary test case</dt><dd>{label(defect.case)}</dd></div>
          <div><dt>Original attempt</dt><dd>A{defect.attempt}</dd></div>
          <div><dt>Revision</dt><dd>{defect.revision ?? s.revision}</dd></div>
          <div><dt>Created</dt><dd>{createdAt}</dd></div>
          {defect.retest !== undefined && <div><dt>Retest attempt</dt><dd>A{defect.retest}</dd></div>}
        </dl>

        <section className="defectPreviewSection testSteps">
          <h3>Steps to reproduce</h3>
          {defect.reproduction?.trim() ? (
            <ol>{stepLines(defect.reproduction).filter(line => line.trim()).map((line, index) => (
              <li key={index}>{line}</li>
            ))}</ol>
          ) : <p>No reproduction steps recorded.</p>}
        </section>
        {(defect.knownIssue || defect.foundInProduction) && <p className="defectPreviewFlags">
          {[defect.knownIssue && "Known issue for release", defect.foundInProduction && "Found in production"].filter(Boolean).join(" · ")}
        </p>}

        <div className="defectPreviewSection">
          <h3>Supporting files</h3>
          <FindingFiles
            file={file}
            showEmpty
            ids={defect.attachments}
            disabled={busy}
            append={
              editable && executionReady(s)
                ? (id) => act("finding_files", {
                    kind: "defect",
                    id: defect.id,
                    attachments: [id],
                  })
                : undefined
            }
          />
        </div>

        <section className="defectPreviewSection">
          <h3>Defect metadata and history</h3>
          <DefectDetails
            members={members}
            defect={defect}
            cases={s.cases}
            label={current ? label : (id) => `Case ${id}`}
            editable={editable}
            busy={busy}
            act={act}
            onDirtyChange={onDirtyChange}
          />
        </section>

        {attempt ? <section className="defectPreviewSection">
          <h3>Original failure · A{attempt.id}</h3>
          <AttemptDetails stage={stage} readOnly attempt={attempt} test={test} />
        </section> : current ? <p role="status">Original test result unavailable in this revision.</p> : (
          <p>Open revision {defect.revision} to view the original test result.</p>
        )}

        {retest ? <section className="defectPreviewSection">
          <h3>Retest · {retest.status} · A{retest.id}</h3>
          <AttemptDetails stage={stage} readOnly attempt={retest} test={test} />
        </section> : defect.retest !== undefined && current ? (
          <p role="status">Retest result A{defect.retest} is unavailable in this revision.</p>
        ) : null}

        {steps[defect.status] ? (
          <button
            className="primary"
            disabled={busy || !executionReady(s) || (!canTest(role) && role !== "developer")}
            onClick={() => act("transition", { id: defect.id })}
          >
            {steps[defect.status]}
          </button>
        ) : defect.status === "ready-for-retest" ? (
          <p>A tester must record a new result. A pass closes the defect. Other outcomes reopen it.</p>
        ) : null}
      </div>
    </SideEditor>
  );
}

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
  const [selectedId, selectDefect] = useState<number>();
  const { accounts, visible, projectKey } = props;
  const [directory, setDirectory] = useState<{ accounts: typeof accounts; projectKey?: string; members: Member[] }>();
  const members = directory && directory.accounts === accounts && directory.projectKey === projectKey ? directory.members : [];
  const [memberError, setMemberError] = useState(false);
  useEffect(() => {
    if (!accounts || visible === false || (!adding && selectedId === undefined && !s.defects.some(d => d.assigneeId))) return;
    let active = true;
    setMemberError(false);
    accounts<Member[]>("assignable_members").then(rows => {
      if (active) setDirectory({ accounts, projectKey, members: rows ?? [] });
    }).catch(() => {
      if (active) {
        setDirectory(undefined);
        setMemberError(true);
      }
    });
    return () => { active = false; };
  }, [accounts, projectKey, visible, adding, selectedId, s.defects]);
  const [previewDirty, setPreviewDirty] = useState(false);
  const previewButton = useRef<HTMLButtonElement | null>(null);
  const searchInput = useRef<HTMLInputElement | null>(null);
  const defectList = useRef<HTMLDivElement | null>(null);
  const previousSelected = useRef<number | undefined>(undefined);
  useLayoutEffect(() => {
    if (previousSelected.current !== undefined && selectedId === undefined && !adding) {
      if (previewButton.current?.isConnected) previewButton.current.focus({ preventScroll: true });
      else if (searchInput.current?.isConnected) searchInput.current.focus({ preventScroll: true });
      else defectList.current?.focus({ preventScroll: true });
    }
    previousSelected.current = selectedId;
  }, [selectedId, adding]);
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
  useEffect(() => writing(dirty || previewDirty), [dirty, previewDirty, writing]);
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
  const selected = selectedId === undefined ? undefined : s.defects.find((defect) => defect.id === selectedId);
  const closePreview = () => {
    setPreviewDirty(false);
    selectDefect(undefined);
  };
  const openPreview = (defect: Defect, button: HTMLButtonElement) => {
    if (adding || (previewDirty && selectedId !== defect.id)) return;
    previewButton.current = button;
    if (selectedId !== defect.id) {
      setPreviewDirty(false);
      selectDefect(defect.id);
    }
  };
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
        d.assigneeId && assigneeName(members, d.assigneeId),
        d.severity,
        d.priority,
        d.status.replaceAll("-", " "),
        d.reproduction,
        d.workaround,
      ].some((t) => t?.toLowerCase().includes(query.trim().toLowerCase())),
    );
  return (
    <>
      {memberError && <p role="alert">Could not load project accounts. Reopen the defect to retry.</p>}
      {!canTest(role) ? (
        <p>
          {role === "developer"
            ? "Update the defect status through Ready for retest. A tester records the result."
            : "Testers and QA leads can log defects and record retest results."}
        </p>
      ) : adding ? (
        <SideEditor title="Log a defect" busy={busy} close={reset}>
          <form
            className="findingForm defectCreateForm"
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
            <fieldset disabled={busy} className="defectCreateFields">
              <section className="defectCreateGroup">
                <h2>Failure and summary</h2>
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
                    />
                  </label>
                </div>
                {!!similar.length && <div className="execContext" role="status">
                  <b>Similar open defects</b>
                  <ul>{similar.map(defect => <li key={defect.id}>{defectId(defect.id)} · {defect.title}</li>)}</ul>
                </div>}
              </section>
              <section className="defectCreateGroup">
                <h2>Classification and ownership</h2>
                <DefectControls members={members} value={metadata} change={edit} cases={s.cases} primary={issue?.case} disabled={busy} />
              </section>
              <section className="defectCreateGroup">
                <h2>Reproduction and attachments</h2>
                <TestSteps
                  label="Steps to reproduce"
                  required={false}
                  value={reproduction}
                  disabled={busy}
                  onChange={describe}
                />
                {reproduction.trim() && !validText(reproduction) && (
                  <small role="alert">Use up to 4096 UTF-8 bytes.</small>
                )}
                <FindingFiles
                  file={file}
                  ids={files}
                  edit={setFiles}
                  disabled={busy}
                />
              </section>
              {issue && <section className="defectCreateGroup">
                <h2>Original failure result</h2>
                <div className="failureContext">
                  <AttemptDetails
                    stage={props}
                    readOnly
                    attempt={issue}
                    test={s.cases.find((c) => c.id === issue.case)}
                  />
                </div>
              </section>}
            </fieldset>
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
              ref={searchInput}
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
              disabled={busy || adding || previewDirty}
              title={previewDirty ? "Save or cancel defect detail edits first." : undefined}
              onClick={() => {
                closePreview();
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
        {!!filtered.length && <div ref={defectList} className="scrollRegion defectList" role="region" aria-label="Defect results" tabIndex={0}>
          <table aria-label="Defects" role="table">
            <thead role="rowgroup"><tr role="row">
              {["Summary", "Owner", "Assign to", "Severity", "Status", "Action"].map(column =>
                <th key={column} scope="col" role="columnheader">{column}</th>)}
            </tr></thead>
            <tbody role="rowgroup">{filtered.map((d) => {
              const current = currentRevision(d);
              const age = defectAge(d);
              const reopens = d.history?.filter(event => event.status === "reopened").length ?? 0;
              const isSelected = selectedId === d.id;
              return (
                <tr role="row" className={`defectRow${isSelected ? " selected" : ""}`} key={d.id}>
                  <td role="cell">
                    <small>
                      {defectId(d.id)} · A{d.attempt} ·
                      Revision {d.revision ?? s.revision}
                    </small>
                    <b>{d.title}</b>
                    <small>{current ? label(d.case) : "Case " + d.case}
                      {age !== null && ` · ${d.status === "closed" ? "Closed after" : "Open"} ${age} d`}{reopens > 0 && ` · Reopened ${reopens}`}
                    </small>
                  </td>
                  <td role="cell" data-label="Owner">{d.owner || "Unassigned"}</td>
                  <td role="cell" data-label="Assign to">{assigneeName(members, d.assigneeId)}</td>
                  <td role="cell" data-label="Severity"
                    data-outcome={
                      d.severity === "Critical" || d.severity === "High"
                        ? "fail"
                        : undefined
                    }
                  >
                    {d.severity || "Unrated"}
                    {d.priority && <small>Priority {d.priority}</small>}
                  </td>
                  <td role="cell" data-label="Status"
                    data-outcome={d.status === "closed" ? "pass" : "blocked"}
                  >
                    {d.status.replaceAll("-", " ")}
                  </td>
                  <td role="cell"><button
                    type="button"
                    className="defectPreviewButton"
                    aria-label={`Preview ${defectId(d.id)}: ${d.title}`}
                    aria-pressed={isSelected}
                    disabled={adding || (previewDirty && !isSelected)}
                    title={previewDirty && !isSelected ? "Save or cancel defect detail edits first." : undefined}
                    onClick={(event) => openPreview(d, event.currentTarget)}
                  >
                    Preview
                  </button></td>
                </tr>
              );
            })}</tbody>
          </table>
        </div>}
      </section>
      {selected && <DefectPreview
        members={members}
        stage={props}
        defect={selected}
        current={currentRevision(selected)}
        label={label}
        close={closePreview}
        dirty={previewDirty}
        onDirtyChange={setPreviewDirty}
      />}
    </>
  );
}
