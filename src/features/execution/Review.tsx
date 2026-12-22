import { SideEditor } from "../SideEditor";
import { FindingFiles } from "./FindingFiles";
import { useState, useEffect } from "react";
import { canTest, canApprove, type StageProps } from "../stage";
import { Picker } from "../requirements/Picker";
import { AttemptDetails, caseName } from "./Evidence";
import { validText } from "./validation";

const checks = {
  build: "Build verified",
  access: "Access verified",
  data: "Test data prepared",
  target: "Target approved",
  plugins: "Adapters verified",
};
export function Readiness({
  w: { state: s },
  role,
  busy,
  act,
  writing,
  temporary,
  go,
  guarded,
}: StageProps) {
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
        {s.planning?.criteria
          ?.filter((r) => r.phase === "Entry")
          .map((r, i) => (
            <p key={i}>
              Entry · {r.title} · {r.status}
            </p>
          ))}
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
  const failures = [
    ...new Map(s.attempts.map((a) => [a.case, a])).values(),
  ].filter((a) => a.status === "fail");
  const [id, pick] = useState("");
  const [title, write] = useState("");
  const [owner, assign] = useState("");
  const [severity, rate] = useState("");
  const valid =
    (!reproduction.trim() || validText(reproduction)) &&
    validText(title) &&
    (!owner.trim() || validText(owner));
  const dirty =
    !!files.length ||
    !!reproduction ||
    !!title ||
    !!id ||
    !!owner ||
    !!severity;
  useEffect(() => writing(dirty), [dirty, writing]);
  const reset = () => {
    openForm(false);
    setFiles([]);
    describe("");
    write("");
    pick("");
    assign("");
    rate("");
  };
  const issue = failures.find((a) => String(a.id) === id);
  const blocked = busy || !s.ready || !canTest(role);
  const label = (id: number) => {
    const c = s.cases.find((c) => c.id === id);
    return c ? caseName(c) : "Case " + id;
  };
  const filtered = [...s.defects]
    .reverse()
    .filter((d) =>
      [
        "DEF-" + String(d.id).padStart(3, "0"),
        d.title,
        d.owner,
        d.severity,
        d.status.replaceAll("-", " "),
        d.reproduction,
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
                  owner: owner.trim() || undefined,
                  severity: severity || undefined,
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
                  onChange={pick}
                  searchable
                  disabled={busy || !canTest(role)}
                  display={(v) => {
                    const a = failures.find((row) => String(row.id) === v);
                    return a
                      ? "A" + v + " · " + label(a.case)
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
            <div className="execPair">
              <div>
                Severity
                <Picker
                  label="Severity"
                  options={["Critical", "High", "Medium", "Low"]}
                  value={severity}
                  onChange={rate}
                  clear
                  disabled={busy || !canTest(role)}
                />
              </div>
              <label>
                Owner
                <input
                  value={owner}
                  onChange={(e) => assign(e.target.value)}
                  disabled={busy || !canTest(role)}
                />
              </label>
            </div>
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
                if (failures.length === 1) pick(String(failures[0].id));
              }}
            >
              Log defect
            </button>
          )}
        </div>
        {!s.defects.length && <p>No defects recorded yet.</p>}
        {filtered.length === 0 && !!s.defects.length && (
          <p>
            No matching defects.{" "}
            <button onClick={() => search("")}>Clear search</button>
          </p>
        )}
        {filtered.map((d) => {
          const current = !d.revision || d.revision === s.revision;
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
                    DEF-{String(d.id).padStart(3, "0")} · A{d.attempt} ·
                    Revision {d.revision ?? s.revision}
                  </small>
                  <b>{d.title}</b>
                  <small>{current ? label(d.case) : "Case " + d.case}</small>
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
              <FindingFiles
                file={file}
                ids={d.attachments}
                disabled={busy}
                append={
                  current && canTest(role) && s.ready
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
                    busy || !s.ready || (!canTest(role) && role !== "developer")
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
        })}
      </section>
    </>
  );
}
