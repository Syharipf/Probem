import { useState } from "react";
import { time } from "../../workspace";
import type { StageProps } from "../stage";
import { closureData, type ClosureSettings, type ReleaseCondition } from "./closureModel";

const checks = [
  ["highPriorityMandatory", "High and Critical requirements need a ready Mandatory case"],
  ["highRiskVerified", "High and Critical risks need passing evidence or active risk acceptance"],
  ["requireRiskSignoff", "Require a second person to approve risk acceptance"],
  ["requireDualSignature", "Require two different QA Leads to sign the release"],
  ["requireProductApproval", "Require named QA Lead and Product owner approvals"],
] as const;
const thresholds = [
  ["minAcCoverage", "Minimum passing AC coverage (%)", 100],
  ["minPassRate", "Minimum pass rate (%)", 100],
  ["maxOpenCritical", "Maximum open critical defects", 10000],
] as const;
const compact = (text: string) => text.replace(/\s+/g, " ").trim();

export function ClosureChecks({ w, go }: Pick<StageProps, "w" | "go">) {
  const rules = closureData(w.state).checks;
  if (!rules.length) return null;
  return (
    <section className="stageCard">
      <h2>Decision checks</h2>
      <div className="scrollRegion decisionCheckList" role="region" aria-label="Decision checks" tabIndex={0}>
        {rules.map((rule, i) => (
          <div className="closeRow decisionCheckRow" key={rule.rule + i}>
            <div className="decisionCheckDetails"><strong>{rule.rule}</strong><small>{rule.detail}</small></div>
            <span className="decisionCheckStatus" data-outcome={rule.status === "Blocking" ? "No-go" : rule.status === "Met" ? "Go" : "Conditional"}>{rule.status}</span>
            <div className="decisionCheckAction">
              {rule.status !== "Met" && rule.target && <button onClick={() => go(rule.target)}>{rule.target}</button>}
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}

export function ClosureControls({ w, act, page, disabled, onDirty }: Pick<StageProps, "w" | "act" | "page"> & {
  disabled: boolean;
  onDirty: (dirty: boolean) => void;
}) {
  const { settings, approvals, approvalHistory, history } = closureData(w.state);
  const [draft, edit] = useState<ClosureSettings>();
  const [reason, setReason] = useState("");
  const [name, setName] = useState("");
  const [note, setNote] = useState("");
  const [reviewerRole, setRole] = useState("QA Lead");
  const value = draft ?? settings;
  const gates = page === "Quality Gates";
  const archive = page === "Archive";
  const release = !gates && !archive;
  const issues = w.state.defects.filter((d) => d.knownIssue && d.status !== "closed");
  const set = (next: Partial<ClosureSettings>) => {
    edit({ ...value, ...next });
    onDirty(true);
  };
  const reset = () => { edit(undefined); setReason(""); setName(""); setNote(""); onDirty(false); };
  const past = new Date().toISOString().slice(0, 10);
  const hasDirty = !!(draft || reason || name || note);
  function updateCondition(index: number, fields: Partial<ReleaseCondition>) {
    set({ conditions: value.conditions.map((row, i) => i === index ? { ...row, ...fields } : row) });
  }
  return (
    <>
      <section className="stageCard">
        <h2>{gates ? "Gate configuration" : archive ? "Backup retention" : "Release conditions and follow-up"}</h2>
        <form className="closeForm" onSubmit={async (event) => {
          event.preventDefault();
          if (draft && reason.trim() && await act("closure_settings", { settings: value, reason: reason.trim() })) reset();
        }}>
          {gates && <>
            <label>Policy template
              <select disabled={disabled} value={value.template || "Custom"} onChange={(e) => {
                const template = e.target.value as ClosureSettings["template"];
                set(template === "Custom" ? { template } : {
                  template, highPriorityMandatory: template === "Major release", highRiskVerified: template === "Major release",
                  requireProductApproval: template === "Major release", minAcCoverage: template === "Major release" ? 100 : null,
                  minPassRate: 100, maxOpenCritical: 0,
                });
              }}>
                <option>Custom</option><option>Hotfix</option><option>Major release</option>
              </select>
            </label>
            {checks.map(([key, label]) => (
              <label className="closeCheckbox" key={key}><input disabled={disabled} type="checkbox" checked={Boolean(value[key])} onChange={(e) => set({ template: "Custom", [key]: e.target.checked })} />{label}</label>
            ))}
            <div className="closeFields">
              {thresholds.map(([key, label, maximum]) => (
                <label key={key}>{label}
                  <input disabled={disabled} type="number" min={0} max={maximum} placeholder="Disabled" value={value[key] ?? ""}
                    onChange={(e) => set({ template: "Custom", [key]: Number.isNaN(e.target.valueAsNumber) ? null : e.target.valueAsNumber })} />
                </label>
              ))}
            </div>
          </>}
          {archive && <label>Retention target (days)
            <input disabled={disabled} type="number" min={1} max={3650} value={value.retentionDays ?? ""}
              onChange={(e) => set({ retentionDays: Number.isNaN(e.target.valueAsNumber) ? null : e.target.valueAsNumber })} />
          </label>}
          {release && <>
            <p>Conditional sign-off requires a dated action and owner for every condition.</p>
            {value.conditions.map((condition, i) => (
              <fieldset key={i} className="closeFields" disabled={disabled}>
                <legend>Condition {i + 1}</legend>
                <label>Action<input required maxLength={1024} value={condition.action} onChange={(e) => updateCondition(i, { action: e.target.value })} /></label>
                <label>Owner<input required maxLength={256} value={condition.owner} onChange={(e) => updateCondition(i, { owner: e.target.value })} /></label>
                <label>Due<input required type="date" value={condition.due} onChange={(e) => updateCondition(i, { due: e.target.value })} />{condition.due < past && <small>Overdue</small>}</label>
                <button type="button" onClick={() => set({ conditions: value.conditions.filter((_, j) => i !== j) })}>Remove condition</button>
              </fieldset>
            ))}
            <button type="button" disabled={disabled || value.conditions.length >= 30} onClick={() => set({ conditions: [...value.conditions, { action: "", owner: "", due: "" }] })}>Add condition</button>
            <label>Rollback plan<textarea disabled={disabled} rows={2} maxLength={4096} value={value.rollback} onChange={(e) => set({ rollback: e.target.value })} /></label>
            <label>Post-release checks<textarea disabled={disabled} rows={2} maxLength={4096} value={value.postRelease} onChange={(e) => set({ postRelease: e.target.value })} /></label>
          </>}
          {draft && <>
            <label>Reason for change<input disabled={disabled} required maxLength={4096} value={reason} onChange={(e) => setReason(e.target.value)} /></label>
            <div className="reqButtons">
              <button className="primary" disabled={disabled || !reason.trim()}>Save changes</button>
              <button disabled={disabled} type="button" onClick={reset}>Discard changes</button>
            </div>
          </>}
        </form>
        {gates && !!history.length && <details>
          <summary>Policy history ({history.length})</summary>
          {[...history].reverse().map((event, i) => (
            <div className="closeRow" key={event.at + i}>
              <div><strong>{event.reason}</strong><small>{event.by} · {time(event.at)} · Revision {event.revision}</small></div>
              <dl>{[...checks, ...thresholds].filter(([key]) => event.before[key] !== event.after[key]).map(([key, label]) =>
                <div key={key}><dt>{label}</dt><dd>{String(event.before[key] ?? "Disabled")} → {String(event.after[key] ?? "Disabled")}</dd></div>
              )}{event.before.template !== event.after.template && <div><dt>Template</dt><dd>{event.before.template || "Default"} → {event.after.template || "Default"}</dd></div>}</dl>
            </div>
          ))}
        </details>}
      </section>
      {release && <>
        <section className="stageCard">
          <h2>Approvals</h2>
          <p>Approvals apply to the selected evidence and decision. The QA Lead records the named reviewers.</p>
          {approvals.map((entry) => <div className="closeRow" key={entry.role}>
            <div><strong>{entry.role} · {entry.name}</strong><small>{entry.note}</small></div><small>{time(entry.at)}</small>
          </div>)}
          {!approvals.length && <p>No current approvals.</p>}
          {!!approvalHistory.length && <details><summary>Approval history ({approvalHistory.length})</summary>
            {[...approvalHistory].reverse().map((entry, i) => <div className="closeRow" key={entry.at + i}><div>{entry.role} · {entry.name}<small>{entry.decision} · r{entry.revision} · {time(entry.at)}</small></div><span>{entry.note}</span></div>)}
          </details>}
          <form className="closeForm" onSubmit={async (event) => {
            event.preventDefault();
            if (await act("closure_approval", { reviewerRole, name: compact(name), note: note.trim() })) reset();
          }}>
            <div className="closeFields">
              <label>Reviewer role<select disabled={disabled || !!draft} value={reviewerRole} onChange={(e) => setRole(e.target.value)}><option>QA Lead</option><option>Product owner</option></select></label>
              <label>Reviewer name<input disabled={disabled || !!draft} required maxLength={256} value={name} onChange={(e) => { setName(e.target.value); onDirty(!!(e.target.value || note)); }} /></label>
            </div>
            <label>Approval note<textarea disabled={disabled || !!draft} required maxLength={4096} rows={2} value={note} onChange={(e) => { setNote(e.target.value); onDirty(!!(e.target.value || name)); }} /></label>
            <div className="reqButtons">
              <button disabled={disabled || !!draft || !compact(name) || !note.trim()}>Record approval</button>
              {hasDirty && !draft && <button type="button" disabled={disabled} onClick={reset}>Discard changes</button>}
            </div>
          </form>
        </section>
        <section className="stageCard">
          <h2>Known issues</h2>
          {!issues.length && <p>No defects marked as known issues.</p>}
          {issues.map((issue) => <div className="closeRow" key={issue.id}>
            <div><strong>DF-{issue.id} · {issue.title}</strong><small>{issue.workaround || "Workaround pending"}</small></div><span>{issue.severity}</span>
          </div>)}
        </section>
      </>}
    </>
  );
}
