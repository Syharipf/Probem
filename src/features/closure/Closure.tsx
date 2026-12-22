import { useEffect, useState } from "react";
import { time } from "../../workspace";
import { canTest, canApprove, type StageProps } from "../stage";
import { Picker } from "../requirements/Picker";
import { Metrics } from "./Metrics";
import { Archive } from "./Archive";
import "./closure.css";

function Decision({
  w,
  act,
  busy,
  role,
  temporary,
  page,
  writing,
  guarded,
  go,
}: StageProps) {
  const s = w.state;
  const [reason, note] = useState("");
  const [expires, expire] = useState("");
  const [selected, select] = useState("");
  const [revision, confirm] = useState(false);
  const gates = page === "Quality Gates";
  const latest = new Map(s.attempts.map((a) => [a.case, a]));
  const failed = s.cases.filter(
    (c) => c.gate === "latency" && latest.get(c.id)?.status === "fail",
  );
  const attempts = new Map(
    failed.map((c) => [String(latest.get(c.id)?.id), c]),
  );
  const current = attempts.get(selected);
  const open = new Set(
    s.defects.filter((d) => d.status !== "closed").map((d) => d.case),
  );
  const blocked = busy || temporary;
  const restricted = !canApprove(role);
  const locked = blocked || restricted || !s.ready;
  const expiry = Date.parse(expires);
  const dirty = !!(reason || expires || selected);
  useEffect(() => {
    writing(dirty);
    return () => writing(false);
  }, [dirty, writing]);
  function clear() {
    note("");
    expire("");
    select("");
  }
  const conditions: [string, boolean][] = [
    ["Plan summary and target build", !!(s.plan.trim() && s.build.trim())],
    [
      "All active requirements mapped",
      s.metrics.total > 0 && s.metrics.total === s.metrics.mapped,
    ],
    [
      "Requirement question notes resolved",
      !s.requirements.some((r) => !r.archived && r.questions?.trim()),
    ],
    [
      "At least one mandatory case",
      s.cases.some((c) => c.gate === "mandatory"),
    ],
  ];
  const eligible = conditions.every(([, ok]) => ok);
  const review = (
    <form
      className="closeForm"
      onSubmit={async (e) => {
        e.preventDefault();
        if (locked || !reason.trim()) return;
        if (gates && (!current || !(expiry > Date.now()))) return;
        if (
          await act(
            gates ? "waive" : "sign",
            gates
              ? {
                  case: current!.id,
                  reason,
                  expires: new Date(expiry).toISOString(),
                }
              : { reason },
          )
        )
          clear();
      }}
    >
      {gates && (
        <>
          <Picker
            disabled={locked}
            label="Failed latency case"
            placeholder="Choose failed latency case"
            options={[...attempts.keys()]}
            display={(id) => {
              const c = attempts.get(id);
              return c
                ? "TC-" + c.id + " · A" + id + " · " + c.title
                : "Attempt changed · Select again";
            }}
            value={selected}
            onChange={select}
          />
          <label>
            Expires (local time)
            <input
              required
              disabled={locked}
              type="datetime-local"
              value={expires}
              onChange={(e) => expire(e.target.value)}
            />
          </label>
          {expires && !(expiry > Date.now()) && (
            <small role="alert">Choose a future time.</small>
          )}
        </>
      )}
      <label>
        {gates ? "Risk and owner" : "Review notes"}
        <textarea
          required
          rows={3}
          value={reason}
          disabled={locked}
          onChange={(e) => note(e.target.value)}
        />
      </label>
      <div className="reqButtons">
        <button
          className="primary"
          disabled={
            locked ||
            !reason.trim() ||
            new TextEncoder().encode(reason).length > 4096 ||
            (gates && (!current || !(expiry > Date.now())))
          }
        >
          {gates ? "Approve waiver" : "Sign decision"}
        </button>
        {dirty && (
          <button type="button" disabled={busy} onClick={clear}>
            Discard changes
          </button>
        )}
      </div>
      {new TextEncoder().encode(reason).length > 4096 && (
        <small>Limit exceeded (4096 bytes).</small>
      )}
    </form>
  );
  return (
    <>
      <div className="closeRow">
        <strong data-outcome={s.decision}>{s.decision}</strong>
        <span>
          {s.approved ? "Approved" : "Unapproved"} baseline ·{" "}
          {s.ready ? "Ready" : "Not ready"}
        </span>
      </div>
      {restricted && (
        <p>Lead access is required for approvals, waivers and sign-off.</p>
      )}
      {!s.ready && (
        <p>Complete Readiness in Environment before a waiver or sign-off.</p>
      )}
      {gates ? (
        <>
          <section className="stageCard">
            <h2>Baseline checks</h2>
            {conditions.map(([label, ok]) => (
              <div className="closeRow" key={label}>
                {label}
                <span data-outcome={ok ? "Go" : "No-go"}>
                  {ok ? "Met" : "Missing"}
                </span>
              </div>
            ))}
            <div className="reqButtons">
              {!s.approved ? (
                <button
                  className="primary"
                  disabled={
                    blocked || restricted || !eligible || guarded || dirty
                  }
                  onClick={() => void act("approve")}
                >
                  Approve baseline
                </button>
              ) : (
                canTest(role) && (
                  <button
                    disabled={blocked || guarded || dirty}
                    onClick={() => confirm(!revision)}
                  >
                    {revision ? "Cancel" : "Start revision"}
                  </button>
                )
              )}
              {s.approved && revision && (
                <button
                  disabled={blocked || guarded || dirty}
                  className="primary"
                  onClick={async () => {
                    if (await act("revise")) confirm(false);
                  }}
                >
                  Confirm new revision
                </button>
              )}
            </div>
            {s.approved && revision && (
              <p>
                A snapshot preserves the current revision. A new revision clears
                attempts, waivers, readiness and sign-off.
              </p>
            )}
          </section>
          <section className="stageCard">
            <h2>Latency waivers</h2>
            <p>
              A waiver applies only to the latest failed latency attempt until
              it expires. Passing requires at least five samples and p95 ≤ 300
              ms.
            </p>
            {failed.length || dirty ? review : <p>No failed latency cases.</p>}
            {s.waivers.map((a, i) => (
              <div key={i} className="closeRow">
                <div>
                  TC-{a.case} · A{a.attempt} · {a.reason}
                  <small>Expires {time(a.expires)}</small>
                </div>
                <span>
                  {Date.parse(a.expires) <= Date.now()
                    ? "Expired"
                    : latest.get(a.case)?.id !== a.attempt
                      ? "Superseded"
                      : "Active"}
                </span>
              </div>
            ))}
          </section>
        </>
      ) : (
        <>
          <section className="stageCard">
            <h2>Review & sign-off</h2>
            <p>
              {s.signoff ||
                "No decision signed. Sign-off records the current decision, including No-go."}
            </p>
            {review}
            <button onClick={() => go("Quality Gates")}>
              Review quality gates
            </button>
          </section>
        </>
      )}
      <section className="stageCard">
        <h2>Case results</h2>
        <p>
          Mandatory cases must pass. Open defects can block release even for
          optional cases.
        </p>
        {!s.cases.length && <p>No cases in this revision.</p>}
        {s.cases.map((c) => (
          <div key={c.id} className="closeRow">
            <div>
              TC-{c.id} · {c.title}
              <small>
                {c.gate}
                {open.has(c.id) ? " · Open defect" : ""}
              </small>
            </div>
            <span>{latest.get(c.id)?.status ?? "Not run"}</span>
          </div>
        ))}
      </section>
    </>
  );
}
export function Closure(props: StageProps) {
  const { w, page, temporary } = props;
  return (
    <section className="closePage">
      <h1>{page}</h1>
      <div className="contextLine">
        Revision {w.state.revision} · {w.state.build || "No target build"}
      </div>
      {temporary && (
        <p>
          Session preview. Open a local project in Probem desktop to approve,
          sign, back up or export.
        </p>
      )}
      {page === "Metrics & Analytics" ? (
        <Metrics state={w.state} />
      ) : page === "Reports" || page === "Archive" ? (
        <Archive key={page} {...props} />
      ) : (
        <Decision key={page} {...props} />
      )}
    </section>
  );
}
