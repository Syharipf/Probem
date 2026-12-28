import { useState } from "react";
import { CircleAlert, Plus, Save, Search, Trash2 } from "lucide-react";
import type { Scope } from "../../workspace";
import { code, type RecordSet } from "../requirements/model";
import { urgent } from "../requirements/riskModel";
import { exitChoices, hasExitCriterion, validateScopeDetails } from "./scopeDetails";
import "./scope.css";

const empty: Scope = {
  plan: "",
  build: "",
  objectives: "",
  included: "",
  excluded: "",
  assumptions: "",
  requirements: [],
};
const sections = [
  [
    "objectives",
    "Test objectives",
    "What must be true for this release to succeed?",
  ],
  [
    "plan",
    "Plan summary & test basis",
    "References, approach, responsibilities and communication cadence",
  ],
  ["build", "Target build", "Release or build identifier"],
  ["included", "In scope", "Features, platforms and user journeys to cover"],
  [
    "assumptions",
    "Constraints & notes",
    "Dependencies, data, environments or time limits",
  ],
] as const;

type Props = {
  data: RecordSet;
  draft?: Scope;
  change: (value?: Scope) => void;
  save: (value: Scope) => Promise<boolean>;
  busy: boolean;
  temporary: boolean;
  error: string;
};

export function ScopeEditor({
  data,
  draft,
  change,
  save,
  busy,
  temporary,
  error,
}: Props) {
  const [query, search] = useState("");
  const [saved, confirm] = useState(false);
  const [requirementView, setRequirementView] = useState<"all" | "selected" | "suggested">("all");
  const baseline = data.scope ?? empty;
  const value = draft ?? baseline;
  const active = data.items.filter((r) => !r.archived);
  const selected = new Set(value.requirements);
  const ids = active.filter((r) => selected.has(r.id)).map((r) => r.id);
  const term = query.trim().toLowerCase();
  const approvedAt = data.workspace.state.planningBaseline?.at ?? data.workspace.state.approvedAt;
  const openDefectCases = new Set(data.defects.filter((d) => d.status.toLowerCase() !== "closed").map((d) => d.case));
  const defectRequirements = new Set(data.cases.filter((test) => openDefectCases.has(test.id)).map((test) => test.req));
  const suggested = new Map(active.map((r) => {
    const edited = r.history?.slice(1).some((entry) =>
      (!approvedAt || entry.at > approvedAt) &&
      Object.keys(entry.changes).some((key) => !["status", "comments", "clarifications", "testability", "risks", "archived"].includes(key)));
    const changed = edited || (!r.history?.length && !!r.updatedAt &&
      (approvedAt ? r.updatedAt > approvedAt : !!r.createdAt && r.updatedAt !== r.createdAt));
    return [r.id, [
      changed && "Requirement changed",
      r.risks?.some(urgent) && "High / critical risk",
      defectRequirements.has(r.id) && "Open defect",
    ].filter((reason): reason is string => !!reason)] as const;
  }));
  const suggestions = active.filter((r) => !selected.has(r.id) && suggested.get(r.id)?.length);
  const notApproved = active.filter((r) => selected.has(r.id) && r.status !== "Approved");
  const noCriteria = active.filter((r) => selected.has(r.id) && !r.criteria?.length && !r.acceptance?.trim());
  const rows = active.filter((r) =>
    (requirementView === "all" || (requirementView === "selected" ? selected.has(r.id) : suggested.get(r.id)?.length)) &&
    [code(r.id), r.title, r.module, r.feature].some((s) =>
      s?.toLowerCase().includes(term),
    ),
  );
  const tooLong = sections.find(
    ([key]) => new TextEncoder().encode(value[key]).length > 4096,
  );
  const disabled = busy || data.locked;
  const criteria = data.planning?.criteria ?? [];
  const exitOptions = exitChoices(criteria);
  const exclusions = value.exclusions ?? [];
  const objectiveMeasures = value.objectiveMeasures ?? [];
  const assumptionReviews = value.assumptionReviews ?? [];
  const detailsError = validateScopeDetails(value, baseline, criteria);
  const valid = !!draft && !!value.objectives.trim() && !tooLong && !detailsError;
  function edit(patch: Partial<Scope>) {
    confirm(false);
    const next = { ...value, ...patch };
    change(
      JSON.stringify(next) === JSON.stringify(baseline) ? undefined : next,
    );
  }
  function selectRequirement(id: number, checked: boolean) {
    const next = new Set(selected);
    if (checked) next.add(id);
    else next.delete(id);
    edit({ requirements: [...next].sort((a, b) => a - b) });
  }
  function updateEntry<K extends "exclusions" | "objectiveMeasures" | "assumptionReviews">(key: K, index: number, row: NonNullable<Scope[K]>[number]) {
    edit({ [key]: (value[key] ?? []).map((entry, i) => i === index ? row : entry) });
  }
  function deleteEntry(key: "exclusions" | "objectiveMeasures" | "assumptionReviews", index: number) {
    edit({ [key]: (value[key] ?? []).filter((_, i) => i !== index) });
  }
  return (
    <form
      className="register scopePage"
      onSubmit={async (e) => {
        e.preventDefault();
        if (!disabled && valid)
          confirm(await save({ ...value, requirements: ids }));
      }}
    >
      <div className="reqHeader">
        <h1>Scope &amp; Objectives</h1>
        <div className="reqButtons">
          <small role="status">
            {busy
              ? "Saving…"
              : data.locked
                ? "Read only"
                : draft
                  ? "Unsaved changes"
                  : saved
                    ? "Saved"
                    : ""}
          </small>
          {draft && (
            <button type="button" disabled={disabled} onClick={() => change()}>
              Discard changes
            </button>
          )}
          <button className="primary" disabled={disabled || !valid}>
            <Save size={15} />
            Save scope
          </button>
        </div>
      </div>
      <div className="contextLine">
        Test Plan · Revision {data.revision}
        {temporary ? " · Session only" : ""}
      </div>
      {(error || tooLong || detailsError) && (
        <p role="alert">
          {error || (tooLong ? tooLong[1] + " exceeds 4096 bytes." : detailsError)}
        </p>
      )}
      <div className="scopeLayout">
        <div className="scopeNotes">
          {sections.map(([key, label, hint]) => (
            <label key={key}>
              {label}
              {key === "objectives" && <small> · Required</small>}
              <textarea
                disabled={disabled}
                required={key === "objectives"}
                rows={key === "build" ? 1 : key === "objectives" ? 4 : 3}
                placeholder={hint}
                value={value[key]}
                onChange={(e) => edit({ [key]: e.target.value })}
              />
            </label>
          ))}
          <section className="scopeStructured">
            <div className="reqHeader">
              <h2>Measurable objectives</h2>
              <button type="button" disabled={disabled || objectiveMeasures.length >= 200 || !exitOptions.length}
                onClick={() => edit({ objectiveMeasures: [...objectiveMeasures,
                  { objective: "", measure: "", exitCriterion: "" }] })}><Plus /> Add objective</button>
            </div>
            {!exitOptions.length ? <small>Define an Exit criterion in Entry &amp; Exit Criteria to link measurable objectives.</small> :
              !objectiveMeasures.length && <small>No measurable objectives yet.</small>}
            {objectiveMeasures.map((row, index) => (
              <div className="scopeEntry" key={index}>
                <div className="scopeEntryTitle"><strong>Objective {index + 1}</strong>
                  <button type="button" aria-label={"Remove objective " + (index + 1)} disabled={disabled}
                    onClick={() => deleteEntry("objectiveMeasures", index)}><Trash2 /></button></div>
                <label>Objective
                  <input aria-label={"Objective " + (index + 1)} required disabled={disabled} value={row.objective} placeholder="Behavior or outcome to achieve"
                    onChange={(e) => updateEntry("objectiveMeasures", index, { ...row, objective: e.target.value })} />
                </label>
                <label>Success measure
                  <textarea aria-label={"Success measure for objective " + (index + 1)} required rows={2} disabled={disabled} value={row.measure} placeholder="Measurable threshold or pass condition"
                    onChange={(e) => updateEntry("objectiveMeasures", index, { ...row, measure: e.target.value })} />
                </label>
                <label>Exit criterion
                  <select aria-label={"Exit criterion for objective " + (index + 1)} required disabled={disabled} value={row.exitCriterion}
                    onChange={(e) => updateEntry("objectiveMeasures", index, { ...row, exitCriterion: e.target.value })}>
                    <option value="">Select an exit criterion</option>
                    {row.exitCriterion && !exitOptions.some((item) => item.key === row.exitCriterion) &&
                      <option value={row.exitCriterion}>{hasExitCriterion(row.exitCriterion, criteria)
                        ? row.exitCriterion.replace(/^title:/, "") + " (legacy link)" : "Unavailable criterion · " + row.exitCriterion}</option>}
                    {exitOptions.map((item) => <option key={item.key} value={item.key}>{item.title}</option>)}
                  </select>
                </label>
                {!!row.exitCriterion && !hasExitCriterion(row.exitCriterion, criteria) &&
                  <small className="scopeWarning">Exit criterion unavailable. Relink before approval.</small>}
              </div>
            ))}
          </section>
          <section className="scopeStructured">
            <div className="reqHeader">
              <h2>Out of scope</h2>
              <button type="button" disabled={disabled || exclusions.length >= 200}
                onClick={() => edit({ exclusions: [...exclusions, { item: "", reason: "" }] })}><Plus /> Add exclusion</button>
            </div>
            {value.excluded && (
              <div className="scopeLegacy">
                <small>Legacy exclusion notes</small>
                <p>{value.excluded}</p>
                <button type="button" disabled={disabled || exclusions.length >= 200}
                  onClick={() => edit({ excluded: "", exclusions: [...exclusions, { item: value.excluded, reason: "" }] })}>
                  Convert to exclusion
                </button>
              </div>
            )}
            {!exclusions.length && !value.excluded && <small>No exclusions recorded.</small>}
            {exclusions.map((row, index) => (
              <div className="scopeEntry" key={index}>
                <div className="scopeEntryTitle"><strong>Exclusion {index + 1}</strong>
                  <button type="button" aria-label={"Remove exclusion " + (index + 1)} disabled={disabled}
                    onClick={() => deleteEntry("exclusions", index)}><Trash2 /></button></div>
                <label>Item
                  <input aria-label={"Excluded item " + (index + 1)} required disabled={disabled} value={row.item} placeholder="Feature, platform or scenario"
                    onChange={(e) => updateEntry("exclusions", index, { ...row, item: e.target.value })} />
                </label>
                <label>Reason
                  <textarea aria-label={"Reason for exclusion " + (index + 1)} required rows={2} disabled={disabled} value={row.reason} placeholder="Why this is excluded"
                    onChange={(e) => updateEntry("exclusions", index, { ...row, reason: e.target.value })} />
                </label>
              </div>
            ))}
          </section>
          <section className="scopeStructured">
            <div className="reqHeader">
              <h2>Assumption reviews</h2>
              <button type="button" disabled={disabled || assumptionReviews.length >= 200}
                onClick={() => edit({ assumptionReviews: [...assumptionReviews,
                  { assumption: "", status: "Unchecked", evidence: "" }] })}><Plus /> Add assumption</button>
            </div>
            <div className="scopeReviewSummary">{["Unchecked", "Verified", "Invalidated"].map((status) => (
              <small key={status} className={status === "Invalidated" ? "scopeWarning" : undefined}>
                {assumptionReviews.filter((row) => row.status === status).length} {status.toLowerCase()}
              </small>
            ))}</div>
            {assumptionReviews.map((row, index) => (
              <div className="scopeEntry" key={index}>
                <div className="scopeEntryTitle"><strong>Assumption {index + 1}</strong>
                  <button type="button" aria-label={"Remove assumption " + (index + 1)} disabled={disabled}
                    onClick={() => deleteEntry("assumptionReviews", index)}><Trash2 /></button></div>
                <label>Assumption
                  <textarea aria-label={"Assumption " + (index + 1)} required rows={2} disabled={disabled} value={row.assumption}
                    onChange={(e) => updateEntry("assumptionReviews", index, { ...row, assumption: e.target.value })} />
                </label>
                <label>Status
                  <select aria-label={"Status for assumption " + (index + 1)} disabled={disabled} value={row.status}
                    onChange={(e) => updateEntry("assumptionReviews", index, {
                      ...row, status: e.target.value as typeof row.status,
                    })}>
                    <option>Unchecked</option><option>Verified</option><option>Invalidated</option>
                  </select>
                </label>
                <label>Evidence or verification notes
                  <textarea aria-label={"Evidence for assumption " + (index + 1)} rows={2} disabled={disabled} value={row.evidence ?? ""}
                    onChange={(e) => updateEntry("assumptionReviews", index, { ...row, evidence: e.target.value })} />
                </label>
              </div>
            ))}
          </section>
        </div>
        <section className="scopeLinks">
          <div className="reqHeader">
            <strong>Requirements in scope</strong>
            <small>
              {ids.length} of {active.length}
            </small>
          </div>
          <progress
            aria-label="Requirements in scope"
            max={active.length || 1}
            value={ids.length}
          />
          {(notApproved.length > 0 || noCriteria.length > 0) && (
            <div className="scopeWarningPanel" role="status">
              <CircleAlert />
              <div><strong>Scope readiness</strong>
                <small>{notApproved.length} selected requirements not approved · {noCriteria.length} without acceptance criteria</small>
              </div>
            </div>
          )}
          {suggestions.length > 0 && (
            <div className="scopeSuggestions">
              <div><strong>{suggestions.length} suggested additions</strong>
                <small>Changed requirements, high risks or open defects</small></div>
              <button type="button" disabled={disabled}
                onClick={() => edit({ requirements: [...new Set([...selected, ...suggestions.map((r) => r.id)])].sort((a, b) => a - b) })}>
                <Plus /> Include suggested
              </button>
            </div>
          )}
          {ids.length !== selected.size && (
            <p>
              Archived requirements are hidden and will be unlinked on save.
            </p>
          )}
          {active.length === 0 ? (
            <p>You can save objectives now and link requirements later.</p>
          ) : (
            <>
              <label className="reqSearch scopeSearch">
                <Search />
                <input
                  type="search"
                  aria-label="Search requirements"
                  placeholder="Search by ID, title, module or feature…"
                  value={query}
                  onChange={(e) => search(e.target.value)}
                />
              </label>
              <div className="scopeRequirementFilters filterChoices" role="group" aria-label="Requirement filters">
                {(["all", "selected", "suggested"] as const).map((filter) => (
                  <button key={filter} type="button" aria-pressed={requirementView === filter}
                    onClick={() => setRequirementView(filter)}>
                    {filter === "all" ? "All" : filter === "selected" ? "In scope" : "Suggested"}
                  </button>
                ))}
              </div>
              {rows.length === 0 && <p>No matching requirements.</p>}
              {rows.map((r) => (
                <label key={r.id}>
                  <input
                    type="checkbox"
                    disabled={disabled}
                    checked={selected.has(r.id)}
                    onChange={(e) => selectRequirement(r.id, e.target.checked)}
                  />
                  <small>{code(r.id)}</small>
                  <div className="scopeRequirementText">
                    <span>{r.title}</span>
                    <div className="scopeRequirementMeta">
                      {selected.has(r.id) && r.status !== "Approved" && <small className="scopeWarning">Not approved</small>}
                      {selected.has(r.id) && !r.criteria?.length && !r.acceptance?.trim() && <small className="scopeWarning">Missing AC</small>}
                      {suggested.get(r.id)?.map((reason) => <small key={reason}>{reason}</small>)}
                    </div>
                  </div>
                </label>
              ))}
            </>
          )}
        </section>
      </div>
    </form>
  );
}
