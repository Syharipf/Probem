import { NextStep } from "../NextStep";
import { ChevronRight, Copy, Download, FileUp, Plus, Search, Trash2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { priorities, type Case, type Payload, type Requirement } from "../../workspace";
import { SideEditor } from "../SideEditor";
import { canApprove, canTest, type StageProps } from "../stage";
import { browserDownload } from "../StageDownloads";
import { code, dateLabel } from "../requirements/model";
import { Picker } from "../requirements/Picker";
import { parseCaseCsv, reviewCaseImport, type CaseImportRow } from "./caseImport";
import type { Row } from "./catalog";
import "./case-repository.css";

const reviews = ["Draft", "In review", "Ready"];
const releaseRoles = ["optional", "mandatory"];
const testTypes = ["functional", "performance"];
const caseName = (id: number) => "TC-" + String(id).padStart(3, "0");
const criterionName = (id: number) => "AC-" + String(id).padStart(3, "0");
const encoder = new TextEncoder();
const isSmall = (value: string, max = 4096) => encoder.encode(value).length <= max;
const titleCase = (value: string) => value.length ? value[0].toUpperCase() + value.slice(1) : value;

type CaseHistory = { version: number; at: string; summary: string; snapshot?: Record<string, unknown> };
type RepositoryCase = Case & {
  testType?: string;
  steps?: string;
  preconditions?: string;
  stepExpected?: string[];
  priority?: string;
  tags?: string[];
  owner?: string;
  estimateMinutes?: number;
  criterionIds?: number[];
  datasetIds?: string[];
  sharedStepIds?: string[];
  review?: string;
  version?: number;
  history?: CaseHistory[];
};
type ProcedureStep = { action: string; expected: string };
type Draft = {
  id?: number;
  req: number;
  title: string;
  gate: string;
  testType: string;
  key: string;
  expected: string;
  preconditions: string;
  steps: ProcedureStep[];
  priority: string;
  tags: string;
  owner: string;
  estimate: string;
  criterionIds: number[];
  datasetIds: string[];
  sharedStepIds: string[];
  review: string;
};
const emptyStep = (): ProcedureStep => ({ action: "", expected: "" });
function caseDraft(test: RepositoryCase | undefined, requirements: Requirement[], legacy?: Row): Draft {
  const procedure = (test?.steps ?? legacy?.notes ?? "").split(/\r?\n/).filter(Boolean);
  const requirement = requirements.find((r) => r.id === test?.req);
  const links = requirement?.criteria?.filter((criterion) => criterion.caseIds?.includes(test!.id)).map((criterion) => criterion.id) ?? [];
  return {
    id: test?.id, req: test?.req ?? (requirements.length === 1 ? requirements[0].id : 0),
    title: test?.title ?? "", key: test?.key ?? "", expected: test?.expected ?? "",
    gate: test?.gate === "latency" ? "mandatory" : test?.gate ?? "optional",
    testType: test?.testType ?? (test?.gate === "latency" ? "performance" : "functional"),
    preconditions: test?.preconditions ?? legacy?.value ?? "",
    steps: procedure.length ? procedure.map((action, index) => ({ action, expected: test?.stepExpected?.[index] ?? "" })) : [emptyStep()],
    priority: test?.priority || "Medium", tags: test?.tags?.join(", ") ?? "",
    owner: test?.owner ?? "", estimate: test?.estimateMinutes ? String(test.estimateMinutes) : "",
    criterionIds: test?.criterionIds ?? links, datasetIds: test?.datasetIds ?? [], sharedStepIds: test?.sharedStepIds ?? [],
    review: test?.review ?? (test ? "Ready" : "Draft"),
  };
}
function tokenTags(value: string) {
  return Array.from(new Set(value.split(",").map((tag) => tag.trim()).filter(Boolean)));
}
function validDraft(draft: Draft, requirement: Requirement | undefined, cases: RepositoryCase[]) {
  if (!draft.title.trim() || !requirement || !draft.expected.trim()) return "Enter a title, requirement and expected result.";
  if (!draft.steps.some((step) => step.action.trim())) return "Enter at least one step.";
  if (draft.steps.some((step) => !step.action.trim() && step.expected.trim())) return "Every expected result needs an action.";
  if (!draft.id && draft.key.trim() && cases.some((test) => test.key === draft.key.trim())) return "Mapping key is already used.";
  const { estimate } = draft;
  if (estimate && (!/^\d+$/.test(estimate) || Number(estimate) > 100000)) return "Estimate must be a whole number from 0 to 100000 minutes.";
  const tags = tokenTags(draft.tags);
  if (tags.length > 50 || tags.some((tag) => !isSmall(tag,128))) return "Use up to 50 tags of 128 bytes each.";
  const fields = [draft.title, draft.key, draft.expected, draft.preconditions,
    draft.steps.map((step) => step.action).join("\n"), ...draft.steps.map((step) => step.expected)];
  if (fields.some((value) => !isSmall(value)) || !isSmall(draft.owner,256) || draft.steps.length > 100)
    return "Limit text to 4,096 bytes per field, owner to 256 bytes, and procedures to 100 steps.";
  return "";
}
function payload(draft: Draft): Payload {
  const steps = draft.steps.filter((step) => step.action.trim());
  return {
    ...(draft.id ? { id: draft.id } : { req: draft.req, key: draft.key.trim() || crypto.randomUUID() }),
    title: draft.title.trim(), gate: draft.gate, testType: draft.testType, expected: draft.expected.trim(),
    preconditions: draft.preconditions.trim(), steps: steps.map((step) => step.action.trim()).join("\n"),
    stepExpected: steps.map((step) => step.expected.trim()), criterionIds: draft.criterionIds,
    priority: draft.priority, tags: tokenTags(draft.tags), owner: draft.owner.trim(),
    estimateMinutes: Number(draft.estimate) || 0, review: draft.review,
    datasetIds: draft.datasetIds, sharedStepIds: draft.sharedStepIds,
  };
}
function Links({ label, entries, value, disabled, change }: {
  label: string;
  entries: { id: string; label: string }[];
  value: string[];
  disabled: boolean;
  change: (value: string[]) => void;
}) {
  const names = new Map(entries.map((row) => [row.id, row.label]));
  return (
    <section className="caseLinks">
      <strong>{label}</strong>
      <Picker label={label} value="" disabled={disabled || entries.every((entry) => value.includes(entry.id))}
        searchable options={entries.filter((entry) => !value.includes(entry.id)).map((entry) => entry.id)}
        placeholder={!entries.length ? "No entries available" : "Add link…"} display={(key) => names.get(key) ?? key}
        onChange={(key) => change([...value, key])} />
      <div className="caseChips">
        {value.map((id) => <button type="button" disabled={disabled} key={id} onClick={() => change(value.filter((key) => key !== id))}
          aria-label={"Unlink " + (names.get(id) ?? id)}>{names.get(id) ?? id} <span aria-hidden="true">×</span></button>)}
      </div>
    </section>
  );
}

export function CaseRepository({ w: { state }, file, visible, busy, role, temporary, act, go, writing }: StageProps) {
  const [draft, change] = useState<Draft>();
  const [query, search] = useState("");
  const [review, selectReview] = useState("");
  const [picked, selectCases] = useState(new Set<number>());
  const [bulk, setBulk] = useState<{ role: string; priority: string; owner: string; tag: string }>();
  const [imports, setImports] = useState<{ rows: CaseImportRow[]; version?: number }>();
  const [shared, setShared] = useState<{ title: string; steps: string }>();
  const [notice, notify] = useState("");
  const [localBusy, setLocalBusy] = useState(false);
  const upload = useRef<HTMLInputElement>(null);
  const clickFocus = useRef<HTMLElement | null>(null);
  const cases: RepositoryCase[] = state.cases;
  const active = state.requirements.filter((r) => !r.archived);
  const legacy = state.catalog?.caseDetails ?? [];
  const datasets = state.catalog?.datasets ?? [];
  const sharedSteps = state.catalog?.sharedSteps ?? [];
  const frozen = !canTest(role) || (state.approved && role !== "personal");
  const disabled = busy || localBusy || frozen;
  const editing = !!(draft || bulk || imports || shared);
  useEffect(() => writing(editing && !frozen), [editing, frozen, writing]);
  const target = draft?.id && cases.find((test) => test.id === draft.id);
  const requirement = active.find((item) => item.id === draft?.req);
  const issue = draft ? validDraft(draft, requirement, cases) : "";
  const shown = cases.filter((test) => (
    (!review || review === (test.review ?? "Ready")) &&
    [test.title, test.key, caseName(test.id), code(test.req), test.owner ?? "", ...(test.tags ?? [])]
      .some((value) => value.toLowerCase().includes(query.trim().toLowerCase()))
  ));
  const update = (patch: Partial<Draft>) => change((current) => current && ({ ...current, ...patch }));
  function moveFocus() {
    if (visible !== false) requestAnimationFrame(() => clickFocus.current?.focus({ preventScroll: true }));
  }
  function open(test?: RepositoryCase, duplicate = false) {
    clickFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    notify("");
    const value = caseDraft(test, active, legacy.find((row) => row.id === String(test?.id)));
    if (duplicate) {
      value.id = undefined;
      value.key = "";
      value.title += " (copy)";
      value.review = "Draft";
    }
    change(value);
  }
  function toggle(id: number) {
    selectCases((old) => {
      const next = new Set(old);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }
  async function saveCase(event: React.FormEvent) {
    event.preventDefault();
    if (disabled || !draft || issue) return;
    if (await act(draft.id ? "case_update" : "case", payload(draft))) {
      change(undefined);
      moveFocus();
    }
  }
  async function applyBulk(event: React.FormEvent) {
    event.preventDefault();
    if (disabled || !bulk) return;
    const tag = bulk.tag.trim();
    const rows = cases.filter((test) => picked.has(test.id)).map((test) => ({
      id: test.id,
      ...(bulk.role ? { gate: bulk.role } : {}),
      ...(bulk.priority ? { priority: bulk.priority } : {}),
      ...(bulk.owner.trim() ? { owner: bulk.owner.trim() } : {}),
      ...(tag ? { tags: Array.from(new Set([...(test.tags ?? []), tag])) } : {}),
    }));
    if (rows.length && await act("case_batch", { rows })) {
      setBulk(undefined);
      selectCases(new Set());
      moveFocus();
    }
  }
  function showImport(cells: string[][]) {
    const rows = reviewCaseImport(cells, cases.map((test) => ({
      ...test, steps: test.steps ?? legacy.find((row) => row.id === String(test.id))?.notes,
    })), active);
    setImports({ rows, version: state.version });
  }
  async function chooseImport() {
    notify("");
    clickFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    if (!file) return upload.current?.click();
    setLocalBusy(true);
    try {
      const rows = await file<string[][]>("import_case_file");
      if (rows) showImport(rows);
    } catch (error) {
      notify(String(error));
    } finally {
      setLocalBusy(false);
    }
  }
  async function readCsv(input: File | undefined) {
    if (!input) return;
    notify("");
    setLocalBusy(true);
    try {
      if (input.size > 4 * 1024 * 1024) throw new Error("CSV must be 4 MiB or smaller.");
      showImport(parseCaseCsv(await input.text()));
    } catch (error) {
      notify(String(error));
    } finally {
      setLocalBusy(false);
    }
  }
  async function importRows() {
    if (!imports || disabled || state.version !== imports.version) return;
    const rows = imports.rows.flatMap((row) => row.payload ? [row.payload] : []);
    if (rows.length && await act("case_batch", { rows })) {
      setImports(undefined);
      moveFocus();
    }
  }
  async function saveShared(event: React.FormEvent) {
    event.preventDefault();
    if (disabled || !shared?.title.trim() || !shared.steps.trim()) return;
    if (!isSmall(shared.title) || !isSmall(shared.steps)) return notify("Shared procedure fields must fit within 4,096 bytes.");
    const id = crypto.randomUUID();
    if (await act("catalog", { section: "sharedSteps", rows: [...sharedSteps,
      { id, title: shared.title.trim(), notes: shared.steps.trim(), value: "" }],
    })) {
      update({ sharedStepIds: [...(draft?.sharedStepIds ?? []), id] });
      setShared(undefined);
      if (!draft) moveFocus();
    }
  }
  const importable = imports?.rows.filter((row) => row.payload).length ?? 0;
  return (
    <section className="caseRepository">
      <div className="reqHeader">
        <h1>Test Cases <small>{cases.length}</small></h1>
        {!frozen && <div className="reqButtons">
          <button type="button" disabled={disabled || editing} onClick={() => {
            clickFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
            setShared({ title: "", steps: "" });
          }}>Shared steps</button>
          <button type="button" disabled={disabled || editing} onClick={() => void chooseImport()}>
            <FileUp /> Import {file ? "CSV or XLSX" : "CSV"}
          </button>
          <button type="button" className="primary" disabled={disabled || editing || !active.length} onClick={() => open()}>
            <Plus /> Add test case
          </button>
        </div>}
      </div>
      <div className="contextLine">Revision {state.revision}{temporary ? " · Session only" : ""}{frozen ? " · Read only" : ""}</div>
      {notice && <p role="alert">{notice}</p>}
      <input ref={upload} type="file" accept=".csv,text/csv" hidden onChange={(event) => {
        void readCsv(event.currentTarget.files?.[0]);
        event.currentTarget.value = "";
      }} />
      <div className="caseToolbar">
        <label className="reqSearch">
          <Search />
          <input type="search" aria-label="Search test cases" placeholder="Search title, mapping key, requirement, owner or tag…"
            value={query} onChange={(event) => search(event.target.value)} />
        </label>
        <Picker label="Review status filter" value={review} clear placeholder="All review statuses" options={reviews} onChange={selectReview} />
        {picked.size > 0 && !frozen && <button type="button" disabled={disabled || editing} onClick={() => {
          clickFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
          setBulk({ role: "", priority: "", owner: "", tag: "" });
        }}>Edit {picked.size} selected</button>}
      </div>
      {shown.length > 0 ? <div className="caseTable scrollRegion" role="region" aria-label="Test case results" tabIndex={0}>
        <table aria-label="Test cases">
          <thead><tr>
            {!frozen && <th scope="col"><input type="checkbox" aria-label="Select all visible test cases"
              checked={shown.every((test) => picked.has(test.id))}
              disabled={editing || busy}
              onChange={(event) => {
                const next = new Set(picked);
                for (const test of shown) {
                  if (event.target.checked) next.add(test.id);
                  else next.delete(test.id);
                }
                selectCases(next);
              }} /></th>}
            <th scope="col">Test case</th><th scope="col">Requirement</th><th scope="col">Role / type</th>
            <th scope="col">Review</th><th scope="col">Owner / estimate</th>
          </tr></thead>
          <tbody>{shown.map((test) => {
            const row = caseDraft(test, active);
            return <tr key={test.id}>
              {!frozen && <td><input type="checkbox" aria-label={"Select " + caseName(test.id)} checked={picked.has(test.id)} disabled={editing || busy} onChange={() => toggle(test.id)} /></td>}
              <th scope="row"><button className="caseRowTitle" type="button" disabled={editing || busy} onClick={() => open(test)}>
                <div><small>{caseName(test.id)} · v{test.version ?? 1}</small><strong>{test.title}</strong>
                  {!!test.tags?.length && <small>{test.tags.join(" · ")}</small>}</div><ChevronRight aria-hidden="true" />
              </button></th>
              <td>{code(test.req)}<small>{row.criterionIds.length} AC linked</small></td>
              <td>{titleCase(row.gate)}<small>{titleCase(row.testType)}</small></td>
              <td><span data-review={row.review}>{row.review}</span>
                {test.needsRetest && <small className="caseWarning">Needs review / retest</small>}</td>
              <td>{row.owner || "Unassigned"}<small>{test.estimateMinutes ? test.estimateMinutes + " min" : "No estimate"}</small></td>
            </tr>;
          })}</tbody>
        </table>
      </div> : <div className="stageCard">
        <p>{cases.length ? "No matching test cases." : "No test cases yet."}</p>
        {!active.length && <NextStep onClick={() => go("Details")}>Open Requirements</NextStep>}
      </div>}
      {draft && !shared && <SideEditor title={draft.id ? caseName(draft.id) + " · Test case" : "Add test case"}
        busy={busy || localBusy} close={() => { change(undefined); moveFocus(); }}>
        <form onSubmit={saveCase} className="caseForm">
          <fieldset disabled={disabled}>
            <label>Test case title<input required value={draft.title} onChange={(event) => update({ title: event.target.value })} /></label>
            <strong>Requirement</strong>
            <Picker label="Requirement" value={draft.req ? String(draft.req) : ""} searchable disabled={disabled || !!draft.id}
              options={active.map((item) => String(item.id))} placeholder="Select requirement"
              display={(id) => code(Number(id)) + " · " + (active.find((item) => String(item.id) === id)?.title ?? "Unavailable")}
              onChange={(id) => update({ req: Number(id), criterionIds: [] })} />
            <Links label="Acceptance criteria" entries={(requirement?.criteria ?? []).map((criterion) => ({
              id: String(criterion.id), label: criterionName(criterion.id) + " · " + (criterion.format === "Gherkin" ? criterion.then : criterion.text),
            }))} value={draft.criterionIds.map(String)} disabled={disabled}
              change={(ids) => update({ criterionIds: ids.map(Number) })} />
            <div className="caseFormGrid">
              <label>Release role<Picker label="Release role" options={releaseRoles} display={titleCase} value={draft.gate}
                disabled={disabled} onChange={(gate) => update({ gate })} /></label>
              <label>Test type<Picker label="Test type" options={testTypes} display={titleCase} value={draft.testType}
                disabled={disabled} onChange={(testType) => update({ testType })} /></label>
              <label>Priority<Picker label="Priority" options={priorities} value={draft.priority} disabled={disabled}
                onChange={(priority) => update({ priority })} /></label>
              <label>Review status<Picker label="Review status" value={draft.review} disabled={disabled}
                options={reviews.filter((status) => status !== "Ready" || draft.review === "Ready" ||
                  (canApprove(role) && !!target && target.review === "In review"))}
                onChange={(status) => update({ review: status })} /></label>
              <label>Owner<input value={draft.owner} onChange={(event) => update({ owner: event.target.value })} /></label>
              <label>Estimate (minutes)<input type="number" min={0} max={100000} step={1}
                value={draft.estimate} onChange={(event) => update({ estimate: event.target.value })} /></label>
            </div>
            {!!target && target.needsRetest && <small className="caseWarning">Review the updated requirement or procedure and record a new result.</small>}
            <label>Tags<input placeholder="Separate tags with commas" value={draft.tags} onChange={(event) => update({ tags: event.target.value })} /></label>
            <label>Mapping key<input readOnly={!!draft.id} value={draft.key} placeholder="Generated when empty"
              onChange={(event) => update({ key: event.target.value })} /></label>
            <label>Preconditions<textarea rows={2} value={draft.preconditions} onChange={(event) => update({ preconditions: event.target.value })} /></label>
            <Links label="Data sets" entries={datasets.map((row) => ({ id: row.id, label: [row.title,row.status].filter(Boolean).join(" · ") }))}
              value={draft.datasetIds} disabled={disabled} change={(datasetIds) => update({ datasetIds })} />
            <Links label="Shared steps" entries={sharedSteps.map((row) => ({ id: row.id, label: row.title }))}
              value={draft.sharedStepIds} disabled={disabled} change={(sharedStepIds) => update({ sharedStepIds })} />
            {draft.sharedStepIds.map((id) => {
              const group = sharedSteps.find((row) => row.id === id);
              return group && <details key={id} className="caseSharedPreview">
                <summary>{group.title}</summary><pre>{group.notes}</pre>
              </details>;
            })}
            <div className="reqButtons">
              <button type="button" disabled={disabled} onClick={() => setShared({ title: "", steps: "" })}><Plus /> New shared steps</button>
            </div>
            <section aria-label="Procedure" className="caseSteps">
              <div className="reqHeader"><strong>Test steps</strong>
                <button type="button" disabled={disabled || draft.steps.length >= 100}
                  onClick={() => update({ steps: [...draft.steps, emptyStep()] })}><Plus /> Add step</button>
              </div>
              <ol>{draft.steps.map((step, index) => <li key={index}>
                <div className="caseFormGrid">
                  <label>Step {index + 1}<textarea rows={2} value={step.action} onChange={(event) => update({
                    steps: draft.steps.map((item, i) => i === index ? {...item, action: event.target.value} : item),
                  })} /></label>
                  <label>Expected result for step {index + 1}<textarea rows={2} value={step.expected} onChange={(event) => update({
                    steps: draft.steps.map((item, i) => i === index ? {...item, expected: event.target.value} : item),
                  })} /></label>
                </div>
                {draft.steps.length > 1 && <button type="button" aria-label={"Remove step " + (index + 1)}
                  onClick={() => update({ steps: draft.steps.filter((_, i) => i !== index) })}><Trash2 /></button>}
              </li>)}</ol>
            </section>
            <label>Overall expected result<textarea required rows={3} value={draft.expected}
              onChange={(event) => update({ expected: event.target.value })} /></label>
          </fieldset>
          {target && <details className="caseVersionHistory">
            <summary>Version history · v{target.version ?? 1}</summary>
            {!(target.history?.length) && <p>No previous versions recorded.</p>}
            {(target.history ?? []).slice().reverse().map((entry) => <div key={entry.version}>
              <strong>v{entry.version} · {dateLabel(entry.at)}</strong><p>{entry.summary}</p>
              {entry.snapshot && <details><summary>Recorded definition</summary><pre>{JSON.stringify(entry.snapshot, null, 2)}</pre></details>}
            </div>)}
          </details>}
          {!!target && <details className="caseVersionHistory">
            <summary>Execution history</summary>
            {state.attempts.filter((attempt) => attempt.case === target.id).reverse().map((attempt) => {
              const caseVersion = (attempt as typeof attempt & { caseVersion?: number }).caseVersion;
              return <p key={attempt.id}>
                {dateLabel(attempt.at)} · {titleCase(attempt.status)} · {attempt.build || "Build not recorded"} · {caseVersion ? "v" + caseVersion : "Version not recorded"}
              </p>;
            })}
          </details>}
          <footer>
            {target && !frozen && <button type="button" disabled={busy} onClick={() => open(target,true)}><Copy /> Duplicate</button>}
            {issue && !frozen && <small>{issue}</small>}
            <button type="button" disabled={busy} onClick={() => { change(undefined); moveFocus(); }}>{frozen ? "Close" : "Cancel"}</button>
            {!frozen && <button type="submit" className="primary" disabled={disabled || !!issue}>{draft.id ? "Save test case" : "Create test case"}</button>}
          </footer>
        </form>
      </SideEditor>}
      {bulk && <SideEditor title={"Edit " + picked.size + " selected cases"} busy={busy} close={() => { setBulk(undefined); moveFocus(); }}>
        <form className="caseForm" onSubmit={applyBulk}>
          <fieldset disabled={disabled}>
            <span>Release role</span><Picker label="Bulk release role" clear placeholder="Keep existing" value={bulk.role}
              options={releaseRoles} display={titleCase} onChange={(value) => setBulk({...bulk, role: value})} />
            <span>Priority</span><Picker label="Bulk priority" clear placeholder="Keep existing" value={bulk.priority}
              options={priorities} onChange={(value) => setBulk({...bulk, priority: value})} />
            <label>Set owner<input placeholder="Keep existing" value={bulk.owner} onChange={(event) => setBulk({...bulk, owner: event.target.value})} /></label>
            <label>Add tag<input placeholder="Keep existing" value={bulk.tag} onChange={(event) => setBulk({...bulk, tag: event.target.value})} /></label>
          </fieldset>
          <footer>
            <button type="button" disabled={busy} onClick={() => { setBulk(undefined); moveFocus(); }}>Cancel</button>
            <button type="submit" className="primary" disabled={disabled || !Object.values(bulk).some((value) => value.trim()) ||
              !isSmall(bulk.owner.trim(),256) || !isSmall(bulk.tag.trim(),128)}>Apply changes</button>
          </footer>
        </form>
      </SideEditor>}
      {shared && <SideEditor title="Shared steps" busy={busy} close={() => { setShared(undefined); if (!draft) moveFocus(); }}>
        <form className="caseForm" onSubmit={saveShared}>
          <fieldset disabled={disabled}>
            {sharedSteps.length > 0 && <div className="caseSharedPreview">
              {sharedSteps.map((group) => <details key={group.id}><summary>{group.title}</summary><pre>{group.notes}</pre></details>)}
            </div>}
            <label>New procedure name<input required value={shared.title}
              onChange={(event) => setShared({ ...shared, title: event.target.value })} /></label>
            <label>Reusable actions<textarea rows={4} required value={shared.steps}
              onChange={(event) => setShared({ ...shared, steps: event.target.value })} /></label>
          </fieldset>
          <footer>
            <button type="button" disabled={busy} onClick={() => { setShared(undefined); if (!draft) moveFocus(); }}>Cancel</button>
            <button type="submit" className="primary" disabled={disabled || !shared.title.trim() || !shared.steps.trim() || sharedSteps.length >= 200}>Create shared steps</button>
          </footer>
        </form>
      </SideEditor>}
      {imports && <SideEditor title="Preview test case import" busy={busy} close={() => { setImports(undefined); moveFocus(); }}>
        <div className="caseImport">
          <p>{importable} ready · {imports.rows.length - importable} skipped</p>
          <button type="button" onClick={() => browserDownload("test-cases.csv",
            "title,requirement,steps,expected,release_role,test_type,acceptance_criteria,priority,tags,owner,estimate_minutes\n",
            "text/csv;charset=utf-8")}><Download /> Download CSV headers</button>
          {state.version !== imports.version && <p role="alert">The project changed. Reopen the file to review against the current project.</p>}
          <ul>{imports.rows.map((row) => <li key={row.number}>
            <strong>Row {row.number} · {row.title}</strong><small>{row.action}{row.error ? " · " + row.error : ""}</small>
          </li>)}</ul>
          <div className="reqButtons">
            <button type="button" disabled={busy} onClick={() => { setImports(undefined); moveFocus(); }}>Cancel</button>
            <button type="button" className="primary" disabled={disabled || !importable || state.version !== imports.version}
              onClick={() => void importRows()}>Apply {importable} rows</button>
          </div>
        </div>
      </SideEditor>}
    </section>
  );
}
