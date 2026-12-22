import { useState } from "react";
import { time } from "../../workspace";
import { Picker } from "../requirements/Picker";
import { canTest, canApprove, type StageProps } from "../stage";

const documents: Record<string, string> = {
  plan: "Test plan",
  rtm: "Traceability matrix",
  cases: "Case catalog",
  runs: "Run log",
  defects: "Defect register",
  closure: "Release closure",
};

export function Archive({
  page,
  w,
  temporary,
  act,
  role,
  busy,
  guarded,
}: StageProps) {
  const reports = page === "Reports";
  const [kind, setKind] = useState("closure");
  const [redacted, redact] = useState(true);
  const [restore, confirm] = useState<number>();
  const disabled = busy || temporary || (!canTest(role) && !canApprove(role));
  const list = w.snapshots.filter(
    (s) => s.op === (reports ? "snapshot" : "backup"),
  );
  return (
    <>
      <section className="stageCard">
        <div className="reqHeader">
          <h2>{reports ? "Report snapshots" : "Local backups"}</h2>
          <button
            className="primary"
            disabled={disabled}
            onClick={() => void act(reports ? "snapshot" : "backup")}
          >
            {reports ? "Freeze snapshot" : "Create backup"}
          </button>
        </div>
        {reports ? (
          <>
            <p>
              Freeze saved project data, then export a standalone HTML document
              from a snapshot. Each file includes the snapshot ID and digest.
            </p>
            <div className="closeTools">
              <Picker
                label="Document"
                options={Object.keys(documents)}
                value={kind}
                display={(key) => documents[key]}
                onChange={setKind}
                disabled={busy}
              />
              <label>
                <input
                  type="checkbox"
                  checked={redacted}
                  onChange={(e) => redact(e.target.checked)}
                />{" "}
                Redact free text
              </label>
            </div>
          </>
        ) : (
          <>
            <p>
              Folder projects also save a copy under .probem/backups. Restoring
              creates a safety backup, replaces saved project data and clears
              readiness and sign-off.
            </p>
            {guarded && <p>Finish editing before restoring a backup.</p>}
            {!canApprove(role) && (
              <p>Only a lead can restore a protected project.</p>
            )}
          </>
        )}
        {list.length === 0 && (
          <p>No {reports ? "snapshots" : "backups"} saved yet.</p>
        )}
        {list.map((entry) => (
          <div key={entry.id} className="closeRow">
            <div>
              <strong>
                {reports ? "SS" : "Backup "}
                {entry.id} · {time(entry.at)}
              </strong>
              <small>SHA-256 · {entry.detail}</small>
            </div>
            {reports ? (
              <button
                disabled={disabled}
                onClick={() =>
                  void act("export", { id: entry.id, kind, redacted })
                }
              >
                Export HTML
              </button>
            ) : restore === entry.id ? (
              <div className="reqButtons">
                <button disabled={busy} onClick={() => confirm(undefined)}>
                  Cancel
                </button>
                <button
                  className="primary"
                  disabled={disabled || guarded || !canApprove(role)}
                  onClick={async () => {
                    if (await act("restore", { id: entry.id }))
                      confirm(undefined);
                  }}
                >
                  Confirm restore #{entry.id}
                </button>
              </div>
            ) : (
              <button
                disabled={disabled || guarded || !canApprove(role)}
                onClick={() => confirm(entry.id)}
              >
                Restore
              </button>
            )}
          </div>
        ))}
      </section>
      {!reports && (
        <>
          <section className="stageCard">
            <h2>Recent activity</h2>
            {w.history.length === 0 && <p>No recorded actions yet.</p>}
            {w.history.map((e) => (
              <div className="closeRow" key={e.id}>
                <div>
                  J{e.id} · {e.op} · {e.role}
                  <small>{e.detail}</small>
                </div>
                <small>{time(e.at)}</small>
              </div>
            ))}
          </section>
        </>
      )}
    </>
  );
}
