import { useEffect, useState } from "react";
import { canTest, type StageProps } from "../stage";
import { closureData, type LessonDetail } from "./closureModel";

const categories = ["Requirements", "Test design", "Environment", "Automation", "Communication", "Implementation", "Other"];
const empty: LessonDetail = { defectId: null, category: "", verification: "", carryForward: false };
const blank = { id: "", title: "", notes: "", owner: "", status: "Proposed", value: "", reference: "" };

type Editor = { row: typeof blank; detail: LessonDetail };
export function Lessons({ w, role, temporary, busy, act, writing, go }: StageProps) {
  const [editor, edit] = useState<Editor>();
  const [destroy, confirm] = useState<string>();
  const [dirty, mark] = useState(false);
  const { lessons } = closureData(w.state);
  const rows = w.state.catalog?.lessons ?? [];
  const disabled = !canTest(role) || temporary || busy;
  useEffect(() => { writing(dirty); return () => writing(false); }, [dirty, writing]);
  function close() { edit(undefined); confirm(undefined); mark(false); }
  function set<K extends keyof Editor>(key: K, patch: Partial<Editor[K]>) {
    edit((current) => current && ({ ...current, [key]: { ...current[key], ...patch } }));
    mark(true);
  }
  return <>
    {!!editor && <section className="stageCard">
      <h2>{rows.some((row) => row.id === editor.row.id) ? "Edit lesson" : "New lesson"}</h2>
      <form className="closeForm" onSubmit={async (event) => {
        event.preventDefault();
        if (await act("closure_lesson", { id: editor.row.id, entry: editor.row, detail: editor.detail })) close();
      }}>
        <label>Observation<input disabled={disabled} required maxLength={4096} value={editor.row.title} onChange={(e) => set("row", { title: e.target.value })} /></label>
        <label>Cause, impact and lesson<textarea disabled={disabled} required maxLength={4096} value={editor.row.notes} onChange={(e) => set("row", { notes: e.target.value })} /></label>
        <div className="closeFields">
          <label>Category<select disabled={disabled} value={editor.detail.category} onChange={(e) => set("detail", { category: e.target.value })}><option value="">Select category</option>{categories.map((name) => <option key={name}>{name}</option>)}</select></label>
          <label>Related defect<select disabled={disabled} value={editor.detail.defectId ?? ""} onChange={(e) => set("detail", { defectId: e.target.value ? Number(e.target.value) : null })}><option value="">Select defect</option>{w.state.defects.map((defect) => <option value={defect.id} key={defect.id}>DF-{defect.id} · {defect.title}</option>)}</select></label>
          <label>Status<select disabled={disabled} value={editor.row.status} onChange={(e) => set("row", { status: e.target.value })}><option>Proposed</option><option>In progress</option><option>Done</option></select></label>
          <label>Owner<input disabled={disabled} maxLength={4096} value={editor.row.owner} onChange={(e) => set("row", { owner: e.target.value })} /></label>
        </div>
        <label>Follow-up action<textarea disabled={disabled} required={editor.detail.carryForward} rows={2} maxLength={4096} value={editor.row.value} onChange={(e) => set("row", { value: e.target.value })} /></label>
        <label>Related evidence<input disabled={disabled} maxLength={4096} value={editor.row.reference} onChange={(e) => set("row", { reference: e.target.value })} /></label>
        <label>Impact verification<textarea disabled={disabled} rows={2} maxLength={4096} value={editor.detail.verification} onChange={(e) => set("detail", { verification: e.target.value })} /></label>
        <label className="closeCheckbox"><input disabled={disabled} type="checkbox" checked={editor.detail.carryForward} onChange={(e) => set("detail", { carryForward: e.target.checked })} /> Show unfinished action in Planning</label>
        <div className="reqButtons"><button className="primary" disabled={disabled || !editor.row.title.trim() || !editor.row.notes.trim()}>Save lesson</button><button type="button" disabled={busy} onClick={close}>Cancel</button></div>
      </form>
    </section>}
    <section className="stageCard">
      <div className="reqHeader"><h2>Lessons and follow-up actions</h2><button disabled={disabled || !!editor} className="primary" onClick={() => edit({ row: { ...blank, id: crypto.randomUUID() }, detail: empty })}>Add lesson</button></div>
      {!rows.length && <p>No lessons recorded.</p>}
      {rows.map((row) => {
        const detail = lessons[row.id] ?? empty;
        return <div className="closeRow" key={row.id}>
          <div><strong>{row.title}</strong><small>{[row.status, detail.category, row.owner].filter(Boolean).join(" · ")}</small>
            <p>{row.notes}</p>{row.value && <p>Follow-up · {row.value}</p>}
            {detail.verification && <p>Verified impact · {detail.verification}</p>}
            {row.reference && <p>Evidence · {row.reference}</p>}
            {detail.defectId !== null && <button onClick={() => go("Defects")}>DF-{detail.defectId}</button>}
            {detail.carryForward && row.status !== "Done" && <small>Follow-up is visible in Planning.</small>}
          </div>
          {destroy === row.id ? <div className="reqButtons"><span>Delete this lesson?</span><button disabled={disabled} onClick={async () => { if (await act("closure_lesson", { id: row.id, delete: true })) close(); }}>Confirm delete</button><button disabled={busy} onClick={() => confirm(undefined)}>Cancel</button></div> : <div className="reqButtons">
            <button disabled={disabled || !!editor} onClick={() => edit({ row: { ...blank, ...row }, detail })}>Edit</button><button disabled={disabled || !!editor} onClick={() => confirm(row.id)}>Delete</button>
          </div>}
        </div>;
      })}
    </section>
  </>;
}
