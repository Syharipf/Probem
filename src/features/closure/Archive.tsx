import { useEffect, useState } from "react";
import { time } from "../../workspace";
import { Picker } from "../requirements/Picker";
import { canTest, canApprove, type StageProps } from "../stage";
import { ClosureControls } from "./ClosureControls";
import { closureData } from "./closureModel";
import type { StageDocument } from "../stlcDocuments";

const documents: Record<string, string> = {
  plan: "Test plan", rtm: "Traceability matrix", cases: "Case catalog",
  runs: "Run log", defects: "Defect register", closure: "Release closure",
};
type Note = { id: number; title: string; workaround?: string };
export type Inspection = {
  id: number; at: string; digest: string; revision: number; version: number; liveVersion: number; build: string; decision: string;
  ready: boolean; signed: boolean; redacted: boolean; againstRevision: number; against?: number;
  planningChanged: boolean; repositoryChanged: boolean; html?: string;
  metrics: {mapped: number; total: number; conclusive: number; planned: number; passes: number};
  changes: { section: string; added: number; removed: number; changed: number }[];
  notes: { requirements: Note[]; knownIssues: Note[] };
  rows: { rule: string; status: string }[];
};

export function reportDocument(snapshot: Inspection): StageDocument {
  const metrics = snapshot.metrics;
  return {
    project: "Probem snapshot SS" + snapshot.id, stage: "QA release summary", side: "outputs",
    revision: snapshot.revision, version: snapshot.version, build: snapshot.build.slice(0, 64),
    redacted: snapshot.redacted, generatedAt: snapshot.at,
    sections: [{ name: "Release summary", rows: [
      { Criterion: "Release decision", Evidence: [snapshot.decision, snapshot.ready ? "Ready" : "Not ready", snapshot.signed ? "Signed" : "Unsigned"].join(" · ") },
      { Criterion: "Coverage", Evidence: `${metrics.mapped} / ${metrics.total} requirements mapped · ${metrics.conclusive} / ${metrics.planned} conclusive cases` },
      { Criterion: "Pass rate", Evidence: `${metrics.passes} / ${metrics.conclusive} conclusive cases passed` },
      { Criterion: "Release notes", Evidence: `${snapshot.notes.requirements.length} verified requirements · ${snapshot.notes.knownIssues.length} known issues` },
      { Criterion: "Gate results", Evidence: `${snapshot.rows.filter((row) => row.status === "Blocking").length} blocking · ${snapshot.rows.filter((row) => row.status === "Conditional").length} conditional` },
      { Criterion: "Snapshot SHA-256", Evidence: snapshot.digest },
    ] }],
  };
}

function releaseNotes(snapshot: Inspection) {
  return [
    `Release notes · Revision ${snapshot.revision}${snapshot.build ? " · " + snapshot.build : ""}`,
    "", `Decision: ${snapshot.decision}`, "", "Verified requirements",
    ...snapshot.notes.requirements.map((row) => `- RQ-${row.id}${row.title ? " · " + row.title : ""}`),
    "", "Known issues",
    ...snapshot.notes.knownIssues.map((row) => `- DF-${row.id}${row.title ? " · " + row.title : ""}${row.workaround ? " · Workaround: " + row.workaround : ""}`),
    "", `Snapshot SHA-256: ${snapshot.digest}`,
  ].join("\n");
}

export function Archive(props: StageProps) {
  const { page, w, temporary, act, role, busy, guarded, file, writing } = props;
  const reports = page === "Reports";
  const [kind, setKind] = useState("closure");
  const [redacted, redact] = useState(true);
  const [snapshot, select] = useState<Inspection>();
  const [against, compare] = useState("");
  const [pending, working] = useState(false);
  const [notice, message] = useState("");
  const [error, fail] = useState("");
  const [dirty, editing] = useState(false);
  const [fingerprint, keyFingerprint] = useState("");
  const disabled = busy || pending || temporary || !canTest(role);
  const { settings } = closureData(w.state);
  const list = w.snapshots.filter((row) => row.op === (reports ? "snapshot" : "backup"));
  useEffect(() => {
    writing(dirty);
    return () => writing(false);
  }, [writing, dirty]);
  function choose(kind: string, redacted: boolean, against: string) {
    select(undefined); message(""); fail("");
    setKind(kind); redact(redacted); compare(against);
  }
  async function inspect(id: number) {
    working(true); fail(""); message(""); select(undefined);
    try {
      const result = await file?.<Inspection>("closure_inspect", {
        id, kind: reports ? "snapshot" : "backup", redacted, report: reports ? kind : undefined,
        against: reports && against && Number(against) !== id ? Number(against) : undefined,
      });
      if (!result) throw new Error("Snapshot inspection is unavailable.");
      select(result);
    } catch (error) { fail(error instanceof Error ? error.message : String(error)); }
    finally { working(false); }
  }
  async function exportPdf(selected: Inspection) {
    working(true); fail(""); message("");
    try {
      const { renderPdf } = await import("../stlcPdf");
      const contents = await renderPdf([reportDocument(selected)]);
      const bytes = Uint8Array.from(atob(contents), (character) => character.charCodeAt(0));
      const digest = await crypto.subtle.digest("SHA-256", bytes);
      const checksum = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
      const name = `qa-summary-ss${selected.id}${selected.redacted ? "-redacted" : ""}.pdf`;
      const saved = await file?.<string>("download_stage", { filename: name, contents });
      if (saved) message(`PDF saved · SHA-256 ${checksum}`);
    } catch (error) { fail(error instanceof Error ? error.message : String(error)); }
    finally { working(false); }
  }
  return (
    <>
      {!reports && <ClosureControls {...props} disabled={disabled || !canApprove(role)} onDirty={editing} />}
      {!reports && <section className="stageCard">
        <h2>Encrypted backup</h2>
        <p>Save a portable backup to another folder using a recipient key installed in your local GPG keyring. Keep the matching private key available for recovery.</p>
        <form className="closeForm" onSubmit={async (event) => {
          event.preventDefault();
          if (disabled || guarded || dirty || !canApprove(role) || !file) return;
          working(true); fail(""); message("");
          try {
            const path = await file<string>("closure_backup_export", { fingerprint: fingerprint.trim() });
            if (path) { message("Encrypted backup saved to " + path); keyFingerprint(""); }
          } catch (error) { fail(error instanceof Error ? error.message : String(error)); }
          finally { working(false); }
        }}>
          <label>Recipient GPG fingerprint<input required maxLength={100} value={fingerprint} disabled={disabled || !file || !canApprove(role)} onChange={(event) => keyFingerprint(event.target.value)} autoComplete="off" /></label>
          <div className="reqButtons">
            <button disabled={disabled || guarded || dirty || !canApprove(role) || !file || !fingerprint.trim()}>Save encrypted backup</button>
            <button type="button" disabled={disabled || !canApprove(role) || !file} onClick={async () => {
              working(true); fail(""); message("");
              try {
                if (await file?.<boolean>("closure_backup_verify")) message("Encrypted backup verified.");
              } catch (error) { fail(error instanceof Error ? error.message : String(error)); }
              finally { working(false); }
            }}>Verify encrypted backup</button>
          </div>
        </form>
      </section>}
      <section className="stageCard">
        <div className="reqHeader">
          <h2>{reports ? "Report snapshots" : "Local backups"}</h2>
          <button className="primary" disabled={disabled || guarded || dirty} onClick={() => void act(reports ? "snapshot" : "backup")}>{reports ? "Freeze snapshot" : "Create backup"}</button>
        </div>
        {reports ? <div className="closeTools">
          <Picker label="Document" options={Object.keys(documents)} value={kind} display={(key) => documents[key]} onChange={(kind) => choose(kind, redacted, against)} disabled={disabled} />
          <label><input type="checkbox" checked={redacted} onChange={(event) => choose(kind, event.target.checked, against)} disabled={disabled} /> Redact free text</label>
          <label>Compare with<select value={against} onChange={(event) => choose(kind, redacted, event.target.value)} disabled={disabled}>
            <option value="">Live workspace</option>{list.map((row) => <option key={row.id} value={row.id}>SS{row.id} · {time(row.at)}</option>)}
          </select></label>
        </div> : <p>Restoring replaces saved project data and creates a safety backup. Check the preview first. Backups beyond the retention target stay in the archive until removed separately.</p>}
        {!!error && <p role="alert">{error}</p>}
        {!!notice && <p role="status">{notice}</p>}
        {!list.length && <p>No {reports ? "snapshots" : "backups"} saved yet.</p>}
        {!!list.length && <div className="scrollRegion" role="region" aria-label={reports ? "Report snapshots" : "Local backups"} tabIndex={0}>{list.map((entry) => {
          const expired = !reports && settings.retentionDays !== null && Date.parse(entry.at) + settings.retentionDays * 86_400_000 < Date.now();
          return <div key={entry.id} className="closeRow">
            <div><strong>{reports ? "SS" : "Backup "}{entry.id} · {time(entry.at)}</strong><small>SHA-256 · {entry.detail}</small>{expired && <small>Beyond retention target</small>}</div>
            <button disabled={disabled || !file} onClick={() => void inspect(entry.id)}>{reports ? "Preview report" : "Verify and preview restore"}</button>
          </div>;
        })}</div>}
      </section>
      {snapshot && <section className="stageCard" aria-label={reports ? "Report preview" : "Restore preview"}>
        <h2>{reports ? `Report preview · SS${snapshot.id}` : `Verified backup #${snapshot.id}`}</h2>
        <p>Revision {snapshot.revision} · {snapshot.decision} · {snapshot.signed ? "Signed" : "Unsigned"}{snapshot.redacted && reports ? " · Redacted" : ""}</p>
        <p>Changes from {snapshot.against ? `SS${snapshot.against}` : "the live workspace"} (revision {snapshot.againstRevision}) to this {reports ? "snapshot" : "backup"}.</p>
        {snapshot.changes.map((row) => <div className="closeRow" key={row.section}><strong>{row.section}</strong><span>{row.added} added · {row.removed} removed · {row.changed} changed</span></div>)}
        <div className="closeRow"><strong>Planning / catalog</strong><span>{snapshot.planningChanged ? "Planning changed" : "Planning matched"} · {snapshot.repositoryChanged ? "Catalog changed" : "Catalog matched"}</span></div>
        {reports ? <>
          {snapshot.html && <iframe sandbox="" className="closeReportPreview" title="Snapshot report preview" srcDoc={snapshot.html} />}
          <details><summary>Release notes preview</summary><pre className="closeReleaseNotes">{releaseNotes(snapshot)}</pre></details>
          <div className="reqButtons">
            <button className="primary" disabled={disabled} onClick={() => void exportPdf(snapshot)}>Export one-page PDF</button>
            <button disabled={disabled} onClick={() => void act("export", { id: snapshot.id, kind, redacted })}>Export HTML</button>
            <button disabled={disabled} onClick={async () => {
              try { await navigator.clipboard.writeText(releaseNotes(snapshot)); message("Release notes copied."); }
              catch { fail("Copy the release notes from the preview."); }
            }}>Copy release notes</button>
          </div>
        </> : <div className="reqButtons">
          <button className="primary" disabled={disabled || guarded || dirty || !canApprove(role) || snapshot.liveVersion !== w.state.version} onClick={async () => {
            if (await act("restore", { id: snapshot.id, reviewedVersion: snapshot.liveVersion })) select(undefined);
          }}>Confirm restore #{snapshot.id}</button>
          <button disabled={pending} onClick={() => select(undefined)}>Cancel</button>
        </div>}
      </section>}
      {!reports && <section className="stageCard">
        <h2>Recent activity</h2>
        {!!w.history.length && <div className="scrollRegion" role="region" aria-label="Recent activity" tabIndex={0}>
          {w.history.map((entry) => <div className="closeRow" key={entry.id}>
            <div>J{entry.id} · {entry.op} · {entry.role}<small>{entry.detail}</small></div><small>{time(entry.at)}</small>
          </div>)}
        </div>}
      </section>}
    </>
  );
}
