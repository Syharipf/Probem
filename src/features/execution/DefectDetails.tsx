import { useState } from "react";
import { priorities, type Case } from "../../workspace";
import { Picker } from "../requirements/Picker";
import type { StageProps } from "../stage";
import { browserDownload } from "../StageDownloads";
import { caseName } from "./Evidence";
import { defectId, draftDescription, type Defect } from "./defectModel";
import { validText } from "./validation";
import "./defects.css";

export type Member = { id: string; username: string; role: string };

export function assigneeName(members: Member[], id?: string) {
  if (!id) return "Unassigned";
  return members.find(member => member.id === id)?.username ?? "Unavailable account";
}

export function defectFields(defect?: Defect) {
  return {
    severity: defect?.severity ?? "",
    assigneeId: defect?.assigneeId ?? "",
    owner: defect?.owner ?? "",
    priority: defect?.priority ?? "",
    caseIds: defect?.caseIds ?? [],
    knownIssue: defect?.knownIssue ?? false,
    workaround: defect?.workaround ?? "",
    foundInProduction: defect?.foundInProduction ?? false,
  };
}

type DefectFields = ReturnType<typeof defectFields>;
export function validDefectFields(value: DefectFields) {
  return (!value.owner.trim() || validText(value.owner)) &&
    (!value.workaround.trim() || validText(value.workaround));
}

export function defectPayload(value: DefectFields) {
  return {
    ...value,
    assigneeId: value.assigneeId || null,
    owner: value.owner.trim() || null,
    severity: value.severity || null,
    priority: value.priority || null,
    workaround: value.workaround.trim() || null,
  };
}

export function DefectControls({ members = [], value, change, cases, primary, disabled }: {
  members?: Member[];
  value: DefectFields;
  change: (value: DefectFields) => void;
  cases: Case[];
  primary?: number;
  disabled: boolean;
}) {
  const [picked, select] = useState("");
  const available = cases.filter(test => test.id !== primary && !value.caseIds.includes(test.id));
  const label = (id: number) => {
    const test = cases.find(test => test.id === id);
    return test ? caseName(test) : `Case ${id}`;
  };
  return <>
    <div className="execPair">
      <div>Severity<Picker label="Severity" options={[...priorities]} value={value.severity} onChange={severity => change({ ...value, severity })} clear disabled={disabled} /></div>
      <div>Priority<Picker label="Priority" options={[...priorities]} value={value.priority} onChange={priority => change({ ...value, priority })} clear disabled={disabled} /></div>
    </div>
    {!!members.length && <div>Assign to
      <Picker label="Assign to" options={members.map(member => member.id)} value={value.assigneeId}
        display={id => assigneeName(members, id)} placeholder="Unassigned" searchable clear disabled={disabled}
        onChange={assigneeId => change({ ...value, assigneeId })} />
    </div>}
    <label>Owner<input value={value.owner} onChange={e => change({ ...value, owner: e.target.value })} disabled={disabled} /></label>
    {!!value.caseIds.length && <ul className="defectLinks" aria-label="Additional test cases">{value.caseIds.map(id => <li key={id}>
      {label(id)} <button type="button" aria-label={`Remove link to ${label(id)}`} disabled={disabled} onClick={() => change({ ...value, caseIds: value.caseIds.filter(caseId => caseId !== id) })}>Remove</button>
    </li>)}</ul>}
    {!!available.length && <div className="defectLinkPicker">
      <Picker label="Link another test case" options={available.map(test => String(test.id))} value={picked} onChange={select} display={id => id ? label(Number(id)) : "Choose another test case"} searchable disabled={disabled || value.caseIds.length >= 50} />
      <button type="button" disabled={disabled || value.caseIds.length >= 50 || !available.some(test => String(test.id) === picked)} onClick={() => {
        change({ ...value, caseIds: [...value.caseIds, Number(picked)] });
        select("");
      }}>Link case</button>
    </div>}
    <div className="defectFlags">
      <label><input type="checkbox" checked={value.knownIssue} disabled={disabled} onChange={e => change({ ...value, knownIssue: e.target.checked })}/> Known issue for release</label>
      <label><input type="checkbox" checked={value.foundInProduction} disabled={disabled} onChange={e => change({ ...value, foundInProduction: e.target.checked })}/> Found in production</label>
    </div>
    <label>Workaround <textarea rows={2} value={value.workaround} disabled={disabled} onChange={e => change({ ...value, workaround: e.target.value })} /></label>
    {!validDefectFields(value) && <small role="alert">Use up to 4096 UTF-8 bytes per field.</small>}
  </>;
}

function csvCell(value: string) {
  return `"${(/^[\s]*[=+\-@]/.test(value) ? `'${value}` : value).replaceAll('"', '""')}"`;
}

export function DefectDetails({ members, defect, cases, label, editable, busy, act, onDirtyChange }: {
  members?: Member[];
  defect: Defect;
  cases: Case[];
  label: (id: number) => string;
  editable: boolean;
  busy: boolean;
  act: StageProps["act"];
  onDirtyChange?: (dirty: boolean) => void;
}) {
  const [edit, showEdit] = useState(false);
  const [value, change] = useState(() => defectFields(defect));
  const id = defectId(defect.id);
  const description = () => draftDescription(defect, label);
  const update = (next: DefectFields) => {
    change(next);
    onDirtyChange?.(true);
  };
  const cancel = () => {
    change(defectFields(defect));
    showEdit(false);
    onDirtyChange?.(false);
  };
  return <div className="defectDetails">
    {edit && editable ? <form className="findingForm" onSubmit={async e => {
      e.preventDefault();
      if (!busy && validDefectFields(value) && await act("defect_update", { id: defect.id, ...defectPayload(value) })) {
        showEdit(false);
        onDirtyChange?.(false);
      }
    }}>
      <DefectControls members={members} value={value} change={update} cases={cases} primary={defect.case} disabled={busy} />
      <footer><button type="button" disabled={busy} onClick={cancel}>Cancel</button><button className="primary" disabled={busy || !validDefectFields(value)}>Save defect details</button></footer>
    </form> : <>
      {defect.caseIds?.length ? <div><h3>Additional test cases</h3><ul>{defect.caseIds.map(caseId => <li key={caseId}>{label(caseId)}</li>)}</ul></div> : null}
      {defect.workaround && <div className="execContext"><b>Workaround</b><p>{defect.workaround}</p></div>}
      {(defect.knownIssue || defect.foundInProduction) && <p>{[defect.knownIssue && "Known issue for release", defect.foundInProduction && "Found in production"].filter(Boolean).join(" · ")}</p>}
      {editable && <div><button type="button" disabled={busy} onClick={() => { change(defectFields(defect)); onDirtyChange?.(false); showEdit(true); }}>Edit defect details</button></div>}
    </>}
    {!!defect.history?.length && <details><summary>Status history ({defect.history.length})</summary><ol>{defect.history.map((event, index) => <li key={`${event.at}-${index}`}>
      <time dateTime={event.at}>{new Date(event.at).toLocaleString()}</time> · {event.status.replaceAll("-", " ")}{event.attempt !== undefined && ` · A${event.attempt}`}
    </li>)}</ol></details>}
    <div className="defectExport">
      <button onClick={() => browserDownload(`${id}-github.md`, `# ${defect.title.replace(/[\r\n]+/g, " ")}\n\n${description()}`, "text/markdown;charset=utf-8")}>Download GitHub issue draft</button>
      <button onClick={() => browserDownload(`${id}-jira.csv`, `Summary,Description,Issue Type\r\n${[defect.title, description(), "Bug"].map(csvCell).join(",")}\r\n`, "text/csv;charset=utf-8")}>Download Jira CSV</button>
    </div>
  </div>;
}
