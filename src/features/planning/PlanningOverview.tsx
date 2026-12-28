import { useState } from "react";
import { Check, ChevronRight, Download, Upload } from "lucide-react";
import { browserDownload } from "../StageDownloads";
import { canApprove, canTest } from "../stage";
import { dateLabel, type RecordSet } from "../requirements/model";
import type { Payload, Scope } from "../../workspace";
import { planOverview } from "./insights";
import { lessonFollowUps } from "../closure/closureModel";
import { sections, validateRow, type Planning, type PlanSection } from "./sections";
import "./planning-overview.css";

type Props = {
  data: RecordSet;
  section: string;
  role: string;
  busy: boolean;
  dirty: boolean;
  command: (op: string, payload?: Payload) => Promise<boolean>;
  download?: (name: string, content: string) => Promise<unknown>;
  navigate: (page: string) => void;
};

const scopeFields = ["objectives", "included", "excluded", "assumptions"] as const;
const omittedFields = new Set([
  "risk", "dependencyIds", "caseIds", "requirementIds", "testTypeIds", "environmentIds",
  "techniqueRequirement", "techniqueDesign", "evidence", "shiftReason", "revisionNotes",
  "waiverReason", "waiverBy", "waiverUntil", "actualHours",
]);
const sectionKeys = Object.keys(sections) as PlanSection[];
const MAX_TEMPLATE_SIZE = 2 * 1024 * 1024;

type Template = {
  format: "probem-planning-v1";
  planning: Planning;
  scope?: Partial<Pick<Scope, (typeof scopeFields)[number]>>;
};

function object(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function cleanTemplate(input: unknown): Template {
  if (!object(input) || input.format !== "probem-planning-v1" || !object(input.planning) ||
    Object.keys(input.planning).some((key) => !sectionKeys.includes(key as PlanSection))) {
    throw new Error("Choose a Probem Planning template.");
  }
  const planning: Planning = {};
  for (const key of sectionKeys) {
    const source = input.planning[key];
    if (source === undefined) continue;
    if (!Array.isArray(source) || source.length > 200) throw new Error("Invalid entries in " + sections[key].title);
    const allowed = new Set(sections[key].fields.map(({ key }) => key).filter((field) => !omittedFields.has(field)));
    planning[key] = source.map((row) => {
      if (!object(row)) throw new Error("Invalid entry in " + sections[key].title);
      const clean = Object.fromEntries(Object.entries(row).filter(([field]) => allowed.has(field)).map(([field, value]) => {
        if (typeof value !== "string") throw new Error("Expected text for " + field);
        return [field, value];
      }));
      if (clean.status) clean.status = key === "criteria" ? "Pending" : "Planned";
      const issue = validateRow(key, clean);
      if (issue) throw new Error(sections[key].title + " · " + issue);
      return clean;
    });
  }
  let scope: Template["scope"];
  const sourceScope = input.scope;
  if (object(sourceScope)) {
    scope = Object.fromEntries(scopeFields.flatMap((key) => {
      const value = sourceScope[key];
      if (typeof value !== "string") return [];
      if (new TextEncoder().encode(value).length > 4096) throw new Error("Scope text exceeds 4,096 bytes.");
      return [[key, value]];
    }));
  }
  return { format: "probem-planning-v1", planning, scope };
}

function planDiff(prev: Record<string, string>[], next: Record<string, string>[]) {
  const index = (rows: Record<string, string>[]) => new Map(rows.map(
    (row, i) => [row.id || String(i), row],
  ));
  const before = index(prev);
  const after = index(next);
  const changed = [...after].flatMap(([id, row]) => {
    const old = before.get(id);
    if (!old) return [];
    const fields = [...new Set([...Object.keys(old), ...Object.keys(row)])].filter((key) => (old[key] ?? "") !== (row[key] ?? ""));
    return fields.length ? [{ id, row, old, fields }] : [];
  });
  return {
    added: [...after].filter(([id]) => !before.has(id)),
    removed: [...before].filter(([id]) => !after.has(id)),
    changed,
  };
}

const scopeLabels: Record<keyof Scope, string> = {
  objectives: "Test objectives",
  included: "In scope",
  excluded: "Out of scope",
  assumptions: "Assumptions and constraints",
  plan: "Plan summary",
  build: "Target build",
  requirements: "Selected requirements",
  exclusions: "Exclusions",
  objectiveMeasures: "Measurable objectives",
  assumptionReviews: "Assumption reviews",
};

function displayDiffValue(key: string, value: string | undefined) {
  if (key === "techniqueDesign" && value) return "Saved technique design";
  if (!value) return "—";
  return value.length <= 150 ? value : value.slice(0, 150) + "…";
}

export function PlanningOverview({ data, section, role, busy, dirty, command, download, navigate }: Props) {
  const [approver, setApprover] = useState("");
  const [comments, setComments] = useState<Record<string, string>>({});
  const [template, setTemplate] = useState<{ name: string; contents: Template }>();
  const [working, setWorking] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const { rows, changes, baseline } = planOverview(data);
  const scope = data.scope;
  const incomplete = rows.filter((row) => !row.complete);
  const applicable = rows.filter(({ key }) => key === "scope"
    ? !scopeFields.some((field) => scope?.[field]?.trim()) && scopeFields.some((field) => template?.contents.scope?.[field]?.trim())
    : !data.planning?.[key as PlanSection]?.length && !!template?.contents.planning[key as PlanSection]?.length);
  const canEdit = canTest(role);
  const disabled = busy || dirty || working;
  const sectionLabel = rows.find(({ key }) => key === section)?.label ?? section;
  const history = data.workspace.state.planningHistory ?? [];
  const carryForward = lessonFollowUps(data.workspace.state);
  const comment = comments[section] ?? "";
  const scopeComplete = rows[0].complete;
  const scopeDifferences = baseline ? (Object.keys(scopeLabels) as (keyof Scope)[]).flatMap((field) => {
    const previous = { ...baseline.scope, plan: baseline.plan, build: baseline.build }[field];
    const current = scope?.[field];
    const display = (value: unknown) => Array.isArray(value) ? value.length + " entries" : displayDiffValue(field, String(value ?? ""));
    const empty = (value: unknown) => value ?? (Array.isArray(previous) || Array.isArray(current) ? [] : "");
    return JSON.stringify(empty(previous)) === JSON.stringify(empty(current))
      ? [] : [{
        field,
        previous: display(previous),
        current: display(current),
        sameCount: Array.isArray(previous) && Array.isArray(current) && previous.length === current.length,
      }];
  }) : [];

  async function run(action: () => Promise<void>) {
    setWorking(true);
    setMessage("");
    setError("");
    try {
      await action();
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : String(problem));
    } finally {
      setWorking(false);
    }
  }

  async function exportTemplate() {
    const value = cleanTemplate({
      format: "probem-planning-v1",
      scope: scope ? Object.fromEntries(scopeFields.map((key) => [key, scope[key]])) : undefined,
      planning: data.planning ?? {},
    });
    const contents = JSON.stringify(value, null, 2);
    if (new TextEncoder().encode(contents).length > MAX_TEMPLATE_SIZE) throw new Error("The template exceeds 2 MiB.");
    if (download) {
      if (await download("probem-planning-template.json", contents) == null) return;
    } else browserDownload("probem-planning-template.json", contents, "application/json");
    setMessage("Planning template exported.");
  }

  return (
    <section className="planningOverview" aria-label="Planning overview">
      <details className="planningPanel">
        <summary>
          <strong>Planning overview</strong>
          <small>{rows.length - incomplete.length}/{rows.length} sections complete</small>
          {baseline && <small>{changes.length ? changes.length + " changed from baseline" : "Matches baseline"}</small>}
        </summary>
        <div className="planningOverviewBody">
          <ul className="planningChecklist" aria-label="Planning sections">
            {rows.map(({ key, label, complete }) => <li key={key}>
              <button type="button" aria-current={key === section ? "page" : undefined} onClick={() => navigate(label)}>
                {complete ? <Check aria-hidden="true" /> : <ChevronRight aria-hidden="true" />}
                <span>{label}</span>
                <small>{complete ? "Complete" : "Needs review"}</small>
              </button>
            </li>)}
          </ul>
          {carryForward.length > 0 && <details className="planningPanel">
            <summary><strong>Lessons carried forward</strong><small>{carryForward.length} open</small></summary>
            <ul>{carryForward.map(row => <li key={row.id}>{row.title}{row.owner ? " · " + row.owner : ""}</li>)}</ul>
            <button type="button" onClick={() => navigate("Lessons Learned")}>Open lessons learned</button>
          </details>}
          <div className="planningOverviewPanels">
            <details className="planningPanel">
              <summary><strong>Plan baseline</strong><small>{baseline ? "Revision " + baseline.revision : "Awaiting approval"}</small></summary>
              {baseline && <>
                <p>Approved by {baseline.by} on {dateLabel(baseline.at)} · Build {baseline.build}</p>
                {changes.length > 0 && <ul className="planningChanges">
                  {changes.map(({ key, label }) => {
                    if (key === "scope") return <li key={key}><b>{label}</b>
                      {scopeDifferences.length ? <ul>{scopeDifferences.map(({ field, previous, current, sameCount }) =>
                        <li key={field}>{scopeLabels[field]} · {sameCount ? "Updated (" + current + ")" : previous + " → " + current}</li>)}</ul> : <small>Updated scope data</small>}
                    </li>;
                    const sectionKey = key as PlanSection;
                    const before = baseline.planning[sectionKey] ?? [];
                    const after = data.planning?.[sectionKey] ?? [];
                    const { added, removed, changed } = planDiff(before, after);
                    return <li key={key}><details>
                      <summary><b>{label}</b> · {added.length} added · {changed.length} updated · {removed.length} removed</summary>
                      <ul>
                        {added.map(([id, row]) => <li key={"added-" + id}>Added · {row.title}</li>)}
                        {removed.map(([id, row]) => <li key={"removed-" + id}>Removed · {row.title}</li>)}
                        {changed.map(({ id, row, old, fields }) => <li key={"updated-" + id}>Updated · {row.title}
                          <ul>{fields.map((field) => <li key={field}>
                            {sections[sectionKey].fields.find(({ key }) => key === field)?.label ?? field}
                            {" · "}
                            {field === "techniqueDesign" ? "Design changed" :
                              displayDiffValue(field, old[field]) + " → " + displayDiffValue(field, row[field])}
                          </li>)}</ul>
                        </li>)}
                        {!added.length && !removed.length && !changed.length && <li>Entry order changed</li>}
                      </ul>
                    </details>
                    </li>;
                  })}
                </ul>}
              </>}
              {canApprove(role) && <form onSubmit={(event) => {
                event.preventDefault();
                if (disabled || !scopeComplete || !approver.trim()) return;
                void run(async () => {
                  if (await command("planning_approve", { by: approver.trim() })) {
                    setApprover("");
                    setMessage("Planning baseline approved.");
                  } else setError("Approval could not be saved.");
                });
              }}>
                <label>Approver name<input required value={approver} onChange={(event) => setApprover(event.target.value)} maxLength={256} disabled={disabled} /></label>
                {!scopeComplete && <small>Complete the objectives, plan summary and target build to approve.</small>}
                {baseline && <small>The new approval becomes the comparison baseline. Earlier approvals remain in history.</small>}
                <button className="primary" disabled={disabled || !scopeComplete || !approver.trim()}>{baseline ? "Approve updated baseline" : "Approve baseline"}</button>
              </form>}
            </details>
            <details className="planningPanel">
              <summary><strong>History and comments</strong><small>{history.length} entries</small></summary>
              {canEdit && <form onSubmit={(event) => {
                event.preventDefault();
                if (!comment.trim() || disabled) return;
                void run(async () => {
                  if (await command("planning_comment", { section, text: comment.trim() })) {
                    setComments((drafts) => ({ ...drafts, [section]: "" }));
                    setMessage("Comment added.");
                  } else setError("Comment could not be saved.");
                });
              }}>
                <label>Comment on {sectionLabel}<textarea rows={2} maxLength={4096} disabled={disabled} value={comment}
                  onChange={(event) => setComments((drafts) => ({ ...drafts, [section]: event.target.value }))} /></label>
                <button type="submit" disabled={disabled || !comment.trim()}>Post comment</button>
              </form>}
              {history.length ? <ol className="planningHistory">
                {[...history].reverse().map((entry, index) => <li key={entry.at + "-" + index}>
                  <small>{dateLabel(entry.at)} · {entry.actor} · Revision {entry.revision} · {rows.find(({ key }) => key === entry.section)?.label ?? "Plan baseline"}</small>
                  <div>{entry.detail}</div>
                </li>)}
              </ol> : <p>No planning activity yet.</p>}
            </details>
            <details className="planningPanel">
              <summary><strong>Planning templates</strong></summary>
              <p>Reuse plan definitions across projects. Imported entries fill empty sections.</p>
              <button type="button" disabled={working || busy} onClick={() => void run(exportTemplate)}><Download aria-hidden="true" /> Export template</button>
              {canEdit && <label className="planningTemplatePick"><Upload aria-hidden="true" /> Choose template
                <input type="file" accept=".json,application/json" disabled={data.locked || disabled}
                  onChange={(event) => {
                    const file = event.target.files?.[0];
                    event.target.value = "";
                    if (!file) return;
                    setTemplate(undefined);
                    void run(async () => {
                      if (file.size > MAX_TEMPLATE_SIZE) throw new Error("The template exceeds 2 MiB.");
                      setTemplate({ name: file.name, contents: cleanTemplate(JSON.parse(await file.text())) });
                    });
                  }} />
              </label>}
              {template && <div className="planningTemplatePreview">
                <b>{template.name}</b>
                {applicable.length ? <ul>{applicable.map(({ label }) => <li key={label}>{label}</li>)}</ul>
                  : <p>No empty sections match this template.</p>}
                <div className="planningTemplateActions">
                  <button type="button" onClick={() => setTemplate(undefined)}>Cancel</button>
                  <button type="button" className="primary" disabled={data.locked || disabled || !applicable.length}
                    onClick={() => void run(async () => {
                      const planning = Object.fromEntries(applicable.filter(({ key }) => key !== "scope").map(({ key }) =>
                        [key, template.contents.planning[key as PlanSection]]));
                      const contents = { planning, scope: applicable.some(({ key }) => key === "scope") ? template.contents.scope : undefined };
                      if (await command("planning_template", contents)) {
                        setTemplate(undefined);
                        setMessage("Planning template applied.");
                      } else setError("Template could not be applied.");
                    })}>Apply template</button>
                </div>
              </div>}
            </details>
          </div>
          {message && <p role="status">{message}</p>}
          {error && <p role="alert">{error}</p>}
        </div>
      </details>
    </section>
  );
}
