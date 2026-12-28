import { useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import type { Payload } from "../../workspace";
import { code, type RecordSet } from "../requirements/model";
import { Picker } from "../requirements/Picker";
import type { PlanRow } from "./sections";
import {
  emptyTechniqueDesign, readTechniqueDesign, numericTechniqueCases, ruleTechniqueCases,
  mergeTechniqueDrafts, techniqueCaseKey, techniqueProgress, MAX_TECHNIQUE_BYTES,
  type TechniqueDesign, type TechniqueRule, type TechniqueCase,
} from "./techniqueDesign";
import "./technique.css";

type Props = {
  row: PlanRow;
  savedRow?: PlanRow;
  data: RecordSet;
  disabled: boolean;
  change: (row: PlanRow) => void;
  createCase?: (payload: Payload) => Promise<boolean>;
};

export function TechniqueEditor({ row, savedRow, data, disabled, change, createCase }: Props) {
  const parsed = readTechniqueDesign(row.techniqueDesign);
  const design = parsed ?? emptyTechniqueDesign();
  const [error, setError] = useState("");
  const [creating, setCreating] = useState(false);
  const busy = disabled || creating;
  const boundary = row.title === "Boundary value analysis";
  const equivalence = row.title === "Equivalence partitioning";
  const decision = row.title === "Decision table testing";
  const transition = row.title === "State transition testing";
  const exploratory = row.title === "Exploratory testing";
  const requirements = data.items.filter(item => !item.archived);
  const requirement = requirements.find(item => String(item.id) === row.techniqueRequirement);
  const linkedCase = (draft: TechniqueCase) => data.cases.find(test => test.key === techniqueCaseKey(draft.id));
  const hasLinked = design.drafts.some(linkedCase);
  const progress = techniqueProgress(row, data.cases, data.attempts, data.build);
  const savedDesign = readTechniqueDesign(savedRow?.techniqueDesign);
  const canCreate = !!createCase && !!requirement && !busy;
  const length = new TextEncoder().encode(row.techniqueDesign ?? "").length;
  function update(patch: Partial<TechniqueDesign>) {
    setError("");
    change({ ...row, techniqueDesign: JSON.stringify({ ...design, ...patch }) });
  }
  function generate(source: "range" | "rules") {
    try {
      const values = source === "range" ? numericTechniqueCases(design, equivalence) : ruleTechniqueCases(row.title, design);
      const drafts = mergeTechniqueDrafts(design.drafts, values);
      if (new TextEncoder().encode(JSON.stringify({ ...design, drafts })).length > MAX_TECHNIQUE_BYTES) {
        throw new Error("The design would exceed its storage limit. Shorten the inputs or remove unused drafts.");
      }
      update({ drafts });
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }
  function editRule(id: string, field: keyof Omit<TechniqueRule, "id">, value: string) {
    update({ rules: design.rules.map(rule => rule.id === id ? { ...rule, [field]: value } : rule) });
  }
  function editDraft(id: string, patch: Partial<Omit<TechniqueCase, "id">>) {
    update({ drafts: design.drafts.map(draft => draft.id === id ? { ...draft, ...patch } : draft) });
  }
  function saved(draft: TechniqueCase) {
    const previous = savedDesign?.drafts.find(item => item.id === draft.id);
    return savedRow?.techniqueRequirement === row.techniqueRequirement && previous &&
      ["title", "preconditions", "steps", "expected", "gate","testType"].every(key => previous[key as keyof TechniqueCase] === draft[key as keyof TechniqueCase]);
  }
  async function create(draft: TechniqueCase) {
    if (!canCreate || !requirement || !createCase || linkedCase(draft) || !saved(draft) || !draft.title.trim() || !draft.expected.trim()) return;
    setCreating(true);
    setError("");
    try {
      const ok = await createCase({ req: requirement.id, title: draft.title.trim(), expected: draft.expected.trim(), key: techniqueCaseKey(draft.id), gate: draft.gate==="latency"?"mandatory":draft.gate??"optional", testType:draft.testType??(draft.gate==="latency"?"performance":"functional"), review:"Draft", preconditions: draft.preconditions, steps: draft.steps });
      if (!ok) setError("Case creation failed. Review the workspace message and retry.");
    } catch (e) {
      setError(String(e));
    } finally {
      setCreating(false);
    }
  }
  const columns = transition ? ["From state", "Event", "To state", "Expected outcome"] : equivalence ? ["Partition", "Representative value", "Expected outcome"] : ["Rule / condition combination", "Inputs or steps", "Expected action"];
  return (
    <section className="techniqueEditor" aria-label="Technique design">
      <h2>Technique design</h2>
      <div className="techniqueFields">
        <div>
          <label>Linked requirement</label>
          <Picker label="Technique linked requirement" searchable clear disabled={busy || hasLinked}
            placeholder="Choose requirement"
            value={row.techniqueRequirement ?? ""}
            options={requirements.map(item => String(item.id))}
            display={value => { const item = requirements.find(r => String(r.id) === value); return item ? code(item.id) + " · " + item.title : value; }}
            onChange={value => change({ ...row, techniqueRequirement: value })} />
        </div>
        <label>Target test cases
          <input type="number" min="1" max="100000" step="1" disabled={busy} value={row.targetCount ?? ""} placeholder="Generated draft count" onChange={e => change({ ...row, targetCount: e.target.value })} />
        </label>
      </div>
      <div className="techniqueMetrics" aria-label="Technique coverage">
        <span>{progress.planned} drafts</span><span>{progress.linked}/{progress.target} linked</span><span>{progress.executed}/{progress.target} executed</span>
        {progress.target > 0 && <progress value={Math.min(progress.linked, progress.target)} max={progress.target} aria-label="Linked test cases against target" />}
      </div>
      {!parsed && <p role="alert">Stored technique design is invalid. Editing the design replaces that invalid content.</p>}
      {(boundary || equivalence) && <div className="techniqueBlock">
        <h3>{boundary ? "Boundary value generator" : "Numeric equivalence generator"}</h3>
        <p>Enter an inclusive valid range and the smallest input increment.</p>
        <div className="techniqueFields techniqueRange">
          {([ ["min", "Minimum"], ["max", "Maximum"], ["step", "Step"] ] as const).map(([key, label]) => <label key={key}>{label}<input inputMode="decimal" disabled={busy} value={design[key]} onChange={e => update({ [key]: e.target.value })} /></label>)}
          {([ ["validOutcome", "Valid expected outcome"], ["invalidOutcome", "Invalid expected outcome"] ] as const).map(([key, label]) => <label key={key} className="techniqueWide">{label}<input disabled={busy} value={design[key]} maxLength={256} onChange={e => update({ [key]: e.target.value })} /></label>)}
        </div>
        <button type="button" disabled={busy} onClick={() => generate("range")}><Plus /> Generate draft cases</button>
      </div>}
      {(equivalence || decision || transition) && <div className="techniqueBlock">
        <h3>{equivalence ? "Custom partitions" : decision ? "Decision table" : "State transitions"}</h3>
        <div className="techniqueRules" role="group" aria-label={equivalence ? "Partition rows" : decision ? "Decision rules" : "State transitions"}>
          {design.rules.map((rule, index) => <div key={rule.id} className="techniqueRule">
            <strong>{equivalence ? "Partition" : decision ? "Rule" : "Transition"} {index + 1}</strong>
            <div className="techniqueFields">
              {columns.map((label, column) => {
                const key = (["a", "b", "c", "d"] as const)[column];
                return <label key={key}>{label}<input maxLength={256} disabled={busy} value={rule[key]} onChange={e => editRule(rule.id, key, e.target.value)} /></label>;
              })}
            </div>
            <button type="button" disabled={busy} aria-label={"Remove design row " + (index + 1)} onClick={() => update({ rules: design.rules.filter(item => item.id !== rule.id) })}><Trash2 /> Remove row</button>
          </div>)}
        </div>
        <div className="techniqueActions">
          <button type="button" disabled={busy} onClick={() => update({ rules: [...design.rules, { id: crypto.randomUUID(), a: "", b: "", c: "", d: "" }] })}><Plus /> Add row</button>
          <button type="button" disabled={busy || !design.rules.length} onClick={() => generate("rules")}><Plus /> Generate draft cases</button>
        </div>
      </div>}
      {exploratory && <div className="techniqueBlock">
        <h3>Exploratory session</h3>
        <div className="techniqueFields">
          <label className="techniqueWide">Session charter<textarea maxLength={1024} rows={3} disabled={busy} value={design.charter} onChange={e => update({ charter: e.target.value })} placeholder="Mission, focus and exclusions" /></label>
          <label>Timebox (minutes)<input type="number" min="1" max="1440" step="1" disabled={busy} value={design.minutes} onChange={e => update({ minutes: e.target.value })} /></label>
          <label>Elapsed (minutes)<input type="number" min="0" max="1440" step="1" disabled={busy} value={design.elapsed} onChange={e => update({ elapsed: e.target.value })} /></label>
          <label className="techniqueWide">Findings<textarea maxLength={1024} rows={4} disabled={busy} value={design.findings} onChange={e => update({ findings: e.target.value })} placeholder="Observations, defects, and follow-up actions" /></label>
        </div>
        {design.minutes && design.elapsed && Number(design.elapsed) > Number(design.minutes) && <small role="status">Session exceeded its timebox.</small>}
      </div>}
      {design.drafts.length > 0 && <div className="techniqueBlock">
        <h3>Draft test cases</h3>
        <p>Review and save the design. Create cases after saving so the links are retained in Planning.</p>
        {design.drafts.map((draft, index) => { const linked = linkedCase(draft); const canEdit = !busy && !linked;
          return <div className="techniqueDraft" key={draft.id}>
            <strong>{linked ? "TC-" + String(linked.id).padStart(3, "0") : "Draft " + (index + 1)}</strong>
            <div className="techniqueFields">
              {([ ["title", "Title"], ["preconditions", "Preconditions"], ["steps", "Steps"], ["expected", "Expected result"] ] as const).map(([key, label]) => <label key={key}>{label}<textarea rows={2} maxLength={512} disabled={!canEdit} value={draft[key]} onChange={e => editDraft(draft.id, { [key]: e.target.value })} /></label>)}
              <label>Release role
                <select value={(linked?.gate??draft.gate)==="latency"?"mandatory":linked?.gate??draft.gate??"optional"} disabled={!canEdit} onChange={e => editDraft(draft.id, { gate: e.target.value as TechniqueCase["gate"] })}>
                  <option value="optional">Optional</option><option value="mandatory">Mandatory</option>
                </select>
              </label>
              <label>Test type<select value={linked?.testType??draft.testType??(draft.gate==="latency"?"performance":"functional")} disabled={!canEdit}
                onChange={e=>editDraft(draft.id,{testType:e.target.value as TechniqueCase["testType"]})}>
                <option value="functional">Functional</option><option value="performance">Performance</option>
              </select></label>
            </div>
            {!linked && <div className="techniqueActions">
              <button type="button" disabled={busy} aria-label={"Remove draft " + (index + 1)} onClick={() => update({ drafts: design.drafts.filter(item => item.id !== draft.id) })}><Trash2 /> Remove draft</button>
              <button type="button" className="primary" disabled={!canCreate || !saved(draft) || !draft.title.trim() || !draft.expected.trim()} onClick={() => void create(draft)}><Plus /> Create linked test case</button>
            </div>}
          </div>;
        })}
      </div>}
      {error && <p role="alert">{error}</p>}
      {length > MAX_TECHNIQUE_BYTES && <p role="alert">Technique design exceeds {MAX_TECHNIQUE_BYTES} bytes. Remove unused drafts or shorten inputs.</p>}
    </section>
  );
}
