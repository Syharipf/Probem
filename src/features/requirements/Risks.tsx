import type { Case } from "../../workspace";
import { RiskSignals, lacksTest } from "./RiskSignals";
import { SideEditor } from "../SideEditor";
import { RiskRegister, type RiskActions } from "./RiskRegister";
import { useState } from "react";
import { Pencil, Plus, Trash2, Search, X } from "lucide-react";
import {
  riskCategories,
  riskStatuses,
  type Risk,
  type Requirement,
} from "../../workspace";
import { code } from "./model";
import { Picker } from "./Picker";
import {
  riskCode,
  unresolved,
  missingMitigation,
  score,
  level,
  likelihoods,
  impacts,
  matches,
  type Rating,
} from "./riskModel";
import { RiskMatrix } from "./RiskMatrix";
import "./risks.css";

type Props = RiskActions & {
  cases: Case[];
  projectWide: boolean;
  project: string;
  items: Requirement[];
  selected?: number;
  select: (id: number) => void;
  writing: (dirty: boolean) => void;
  locked: boolean;
  temporary: boolean;
  busy: boolean;
  showDetails: () => void;
  error: string;
  save: (id: number, rows: Risk[]) => Promise<boolean>;
};
const newRisk = (rows: Risk[]): Risk => ({
  id: Math.max(0, ...rows.map((r) => r.id)) + 1,
  title: "",
  description: "",
  category: "Functional",
  likelihood: 3,
  impact: 3,
  mitigation: "",
  status: "Open",
});
function Badge({ risk }: { risk: Rating }) {
  return (
    <span
      className="riskBadge"
      data-level={level(risk)}
      title={"Likelihood " + risk.likelihood + " × impact " + risk.impact}
    >
      {level(risk)} · {score(risk)}
    </span>
  );
}
function RiskForm({
  draft,
  cases,
  change,
  busy,
  submit,
  cancel,
}: {
  draft: Risk;
  cases: Case[];
  change: (r: Risk) => void;
  busy: boolean;
  submit: (r: Risk) => void;
  cancel: () => void;
}) {
  const partialResidual = (draft.residualLikelihood == null) !== (draft.residualImpact == null);
  const invalid = [draft.title, draft.description, draft.mitigation].some(
    (text) => new TextEncoder().encode(text).length > 4096,
  );
  function rating(
    name: "likelihood" | "impact",
    label: string,
    labels: string[],
  ) {
    return (
      <div className="pickField">
        {label}
        <Picker
          label={label}
          value={String(draft[name])}
          options={labels.map((_, i) => String(i + 1))}
          display={(v) => v + " · " + labels[+v - 1]}
          onChange={(v) => change({ ...draft, [name]: +v })}
        />
      </div>
    );
  }
  return (
    <form
      className="riskForm"
      onSubmit={(e) => {
        e.preventDefault();
        if (!invalid && !partialResidual && draft.title.trim())
          submit({
            ...draft,
            title: draft.title.trim(),
            description: draft.description.trim(),
            mitigation: draft.mitigation.trim(),
          });
      }}
    >
      <fieldset disabled={busy}>
        <div className="riskLine">
          <b>{riskCode(draft.id)}</b>
          <span role="status">
            {draft.likelihood} × {draft.impact} = <Badge risk={draft} />
          </span>
        </div>
        <label>
          Risk title
          <input
            autoFocus
            required
            placeholder="What could go wrong?"
            value={draft.title}
            onChange={(e) => change({ ...draft, title: e.target.value })}
          />
        </label>
        <div className="propertyGrid">
          <div className="pickField">
            Category
            <Picker
              label="Risk category"
              value={draft.category}
              options={riskCategories}
              onChange={(v) =>
                change({ ...draft, category: v as Risk["category"] })
              }
            />
          </div>
          <div className="pickField">
            Status
            <Picker
              label="Risk status"
              value={draft.status}
              options={riskStatuses.filter((status) => status !== "Accepted" && status !== "Pending approval" || draft.status === "Accepted")}
              onChange={(v) =>
                change({ ...draft, status: v as Risk["status"] })
              }
            />
          </div>
          {rating("likelihood", "Likelihood", likelihoods)}
          {rating("impact", "Impact", impacts)}
        </div>
        <details className="riskScoreGuide">
          <summary>Score guide</summary>
          <table>
            <thead><tr><th scope="col">Score</th><th scope="col">Likelihood</th><th scope="col">Impact</th></tr></thead>
            <tbody>
              <tr><th scope="row">1</th><td>Rare · exceptional conditions only</td><td>Cosmetic · task still works</td></tr>
              <tr><th scope="row">2</th><td>Unlikely · occasional edge case</td><td>Minor · easy workaround</td></tr>
              <tr><th scope="row">3</th><td>Possible · occurs in regular use</td><td>Moderate · workflow disrupted</td></tr>
              <tr><th scope="row">4</th><td>Likely · recurs on common paths</td><td>Major · core workflow blocked</td></tr>
              <tr><th scope="row">5</th><td>Almost certain · repeatable in normal use</td><td>Severe · data loss or irreversible harm</td></tr>
            </tbody>
          </table>
          <p>Multiply likelihood by impact. Low 1–4 · Medium 5–9 · High 10–19 · Critical 20–25.</p>
        </details>
        <label>
          Cause and consequence
          <textarea
            rows={3}
            value={draft.description}
            placeholder="What triggers this risk and who would be affected?"
            onChange={(e) => change({ ...draft, description: e.target.value })}
          />
        </label>
        <label>
          Mitigation
          <textarea
            rows={3}
            value={draft.mitigation}
            placeholder="How will you reduce the risk or verify the fix?"
            onChange={(e) => change({ ...draft, mitigation: e.target.value })}
          />
        </label>
        <div className="propertyGrid">
          <label>Mitigation owner
            <input maxLength={256} value={draft.owner ?? ""} onChange={(e) => change({ ...draft, owner: e.target.value })} />
          </label>
          <label>Mitigation due date
            <input type="date" value={draft.dueDate ?? ""} onChange={(e) => change({ ...draft, dueDate: e.target.value })} />
          </label>
          {([["residualLikelihood", "Residual likelihood"], ["residualImpact", "Residual impact"]] as const).map(([key, label]) => (
            <label key={key}>{label}
              <select value={draft[key] ?? ""} onChange={(e) => change({ ...draft, [key]: e.target.value ? Number(e.target.value) : undefined })}>
                <option value="">Unrated</option>
                {[1, 2, 3, 4, 5].map((score) => <option key={score}>{score}</option>)}
              </select>
            </label>
          ))}
        </div>
        {partialResidual && <p role="alert">Set both residual values or leave both unrated.</p>}
        <RiskSignals risk={draft} />
        <details className="riskCaseLinks">
          <summary>Linked test cases · {draft.caseIds?.length ?? 0}</summary>
          {!cases.length && <p>Create test cases under this requirement to link them.</p>}
          {cases.map((test) => (
            <label className="riskCaseOption" key={test.id}>
              <input type="checkbox" checked={draft.caseIds?.includes(test.id) ?? false}
                onChange={(e) => {
                  const links = draft.caseIds ?? [];
                  change({ ...draft, caseIds: e.target.checked ? [...links, test.id] : links.filter((id) => id !== test.id) });
                }} />
              <span>TC-{test.id} · {test.title}</span>
            </label>
          ))}
        </details>
        {invalid && <p role="alert">Maximum 4,096 bytes per field.</p>}
        <div className="riskActions">
          <button type="button" onClick={cancel}>
            Cancel
          </button>
          <button className="primary" disabled={invalid || partialResidual || !draft.title.trim()}>
            Save risk
          </button>
        </div>
      </fieldset>
    </form>
  );
}

export function Risks({
  cases,
  projectWide,
  project,
  items,
  selected,
  select,
  writing,
  locked,
  temporary,
  busy,
  showDetails,
  error,
  save,
  accept,
  endorse,
  fromDefect,
  defects,
}: Props) {
  const active = items.filter((r) => !r.archived);
  const [editing, setEditing] = useState<{
    requirement: number;
    draft: Risk;
  }>();
  const focus = editing?.requirement ?? selected;
  const record = active.find((r) => r.id === focus) ?? active[0];
  const labels = new Map(
    active.map((r) => [String(r.id), code(r.id) + " · " + r.title]),
  );
  const [uncoveredOnly, showUncovered] = useState(false);
  const [query, search] = useState("");
  const [status, filter] = useState("");
  const [cell, pick] = useState<Rating>();
  const [removing, remove] = useState<number>();
  const [message, notify] = useState("");
  const draft = editing?.draft;
  const rows = record?.risks ?? [];
  const filtered = rows.filter(
    (r) =>
      (!uncoveredOnly || lacksTest(r)) &&
      (!status || r.status === status) &&
      [r.title, r.description, r.mitigation, r.category, riskCode(r.id)].some(
        (s) => s.toLowerCase().includes(query.trim().toLowerCase()),
      ),
  );
  const shown = filtered
    .filter((r) => matches(r, cell))
    .sort((a, b) => score(b) - score(a) || a.id - b.id);
  function reset() {
    showUncovered(false);
    search("");
    filter("");
    pick(undefined);
    remove(undefined);
    notify("");
  }
  function edit(value?: Risk, owner = record) {
    writing(!!value);
    select(owner.id);
    setEditing(value ? { requirement: owner.id, draft: value } : undefined);
    remove(undefined);
    notify("");
  }
  async function commit(next: Risk[], result: string, owner = record) {
    if (locked || busy || !owner) return;
    if (await save(owner.id, next)) {
      edit(undefined, owner);
      reset();
      notify(result);
    }
  }
  function submit(risk: Risk) {
    const next = rows.some((r) => r.id === risk.id)
      ? rows.map((r) => (r.id === risk.id ? risk : r))
      : [...rows, risk];
    void commit(
      next,
      (projectWide ? code(record.id) + " / " : "") +
        riskCode(risk.id) +
        " saved",
    );
  }
  const adding = !!draft && !rows.some((r) => r.id === draft.id);
  const total = projectWide
    ? active.reduce((n, r) => n + (r.risks?.length ?? 0), 0)
    : rows.length;
  const heading = projectWide ? "Risk Register" : "Risks";
  return (
    <section className="riskPage">
      <div className="reqHeader">
        <h1>
          {heading} <small>{total}</small>
        </h1>
        {record && !projectWide && !locked && !draft && (
          <button
            className="primary"
            disabled={busy || rows.length >= 100}
            onClick={() => edit(newRisk(rows))}
          >
            <Plus />
            Add risk
          </button>
        )}
      </div>
      <div className="contextLine">
        {temporary
          ? "Temporary workspace · Changes are lost on reload."
          : locked
            ? "Read only"
            : projectWide
              ? project + " · Active requirements"
              : "Saved locally"}
      </div>
      {record && draft && (
        <SideEditor
          title={adding ? "Add risk" : "Edit risk"}
          busy={busy}
          close={() => edit()}
          error={error}
        >
          {projectWide && adding ? (
            <Picker
              label="Requirement"
              value={String(record.id)}
              options={active
                .filter((r) => (r.risks?.length ?? 0) < 100)
                .map((r) => String(r.id))}
              searchable
              disabled={busy}
              display={(v) => labels.get(v) ?? ""}
              onChange={(v) => {
                const owner = active.find((r) => r.id === +v);
                if (owner)
                  edit({ ...draft, id: newRisk(owner.risks ?? []).id }, owner);
              }}
            />
          ) : (
            <p>
              {code(record.id)} · {record.title}
            </p>
          )}
          <RiskForm
            draft={draft}
            cases={cases.filter((test) => test.req === record.id)}
            change={(value) => edit(value)}
            submit={submit}
            busy={busy}
            cancel={() => edit()}
          />

          {projectWide && (
            <RiskMatrix
              rows={rows}
              editing
              disabled={busy}
              selected={draft}
              choose={(rating) => edit({ ...draft, ...rating })}
            />
          )}
        </SideEditor>
      )}
      {projectWide && record && (
        <div inert={!!draft}>
          <RiskRegister
            accept={accept}
            endorse={endorse}
            fromDefect={fromDefect}
            defects={defects}
            active={active}
            busy={busy}
            locked={locked}
            message={message}
            error={error}
            start={(owner, risk) =>
              edit(risk ?? newRisk(owner.risks ?? []), owner)
            }
            remove={(owner, risk) =>
              commit(
                (owner.risks ?? []).filter((r) => r.id !== risk.id),
                "Risk removed",
                owner,
              )
            }
          />
        </div>
      )}
      {projectWide && record ? null : !record ? (
        <div className="reqEmpty">
          <h2>No active requirements</h2>
          <p>
            Create or restore a requirement in Details to identify its risks.
          </p>
          <button onClick={showDetails}>Open Details</button>
        </div>
      ) : (
        <>
          <div className="riskContext">
            <Picker
              label="Requirement"
              searchable
              options={[...labels.keys()]}
              value={String(record.id)}
              disabled={busy || !!draft}
              display={(v) => labels.get(v) ?? ""}
              onChange={(v) => {
                select(+v);
                reset();
              }}
            />
            <span>{rows.filter(unresolved).length} unresolved</span>
            <span>
              {rows.filter(missingMitigation).length} high or critical without
              mitigation
            </span>
          </div>
          {record.risk?.trim() && (
            <details className="legacyRisk">
              <summary>Original risk note</summary>
              <p>{record.risk}</p>
            </details>
          )}
          {error && <div role="alert">{error}</div>}
          <div className="riskLayout">
            <RiskMatrix
              rows={filtered}
              editing={!!draft}
              disabled={busy}
              selected={draft ?? cell}
              choose={(rating) =>
                draft
                  ? edit({ ...draft, ...rating })
                  : pick(cell && matches(rating, cell) ? undefined : rating)
              }
            />
            <div className="riskWork">
              <div inert={!!draft}>
                {rows.length > 0 && (
                  <div className="riskFilters">
                    <label className="reqSearch">
                      <Search />
                      <input
                        type="search"
                        placeholder="Search risks…"
                        aria-label="Search risks"
                        value={query}
                        onChange={(e) => {
                          search(e.target.value);
                          pick(undefined);
                          remove(undefined);
                        }}
                      />
                    </label>
                    <Picker
                      label="Risk status filter"
                      clear
                      placeholder="All statuses"
                      options={riskStatuses}
                      value={status}
                      onChange={(v) => {
                        filter(v);
                        pick(undefined);
                        remove(undefined);
                      }}
                    />
                    <button className="filterToggle" aria-pressed={uncoveredOnly} onClick={() => {
                      showUncovered(!uncoveredOnly);
                      pick(undefined);
                    }}>High & critical without tests · {rows.filter(lacksTest).length}</button>
                    {cell && (
                      <button onClick={() => pick(undefined)}>
                        Likelihood {cell.likelihood} × impact {cell.impact}
                        <X />
                      </button>
                    )}
                  </div>
                )}
                {message && <small role="status">{message}</small>}
                {!shown.length && (
                  <div className="riskEmpty">
                    <h2>
                      {rows.length ? "No matching risks" : "No risks recorded"}
                    </h2>
                    {rows.length ? (
                      <button onClick={reset}>Clear filters</button>
                    ) : (
                      <p>
                        Describe a possible failure, rate its likelihood and
                        impact, then record how to reduce it.
                      </p>
                    )}
                  </div>
                )}
                {shown.map((r) => (
                  <section className="riskItem" key={r.id}>
                    <div className="riskLine">
                      <small>
                        {riskCode(r.id)} · {r.category}
                      </small>
                      <Badge risk={r} />
                      <span>{r.status}</span>
                      {!locked && (
                        <div className="riskActions">
                          <button
                            aria-label={"Edit " + riskCode(r.id)}
                            disabled={busy}
                            onClick={() => edit(r)}
                          >
                            <Pencil />
                          </button>
                          <button
                            disabled={busy}
                            aria-label={"Delete " + riskCode(r.id)}
                            onClick={() => remove(r.id)}
                          >
                            <Trash2 />
                          </button>
                        </div>
                      )}
                    </div>
                    <h2>{r.title}</h2>
                    <small>
                      {likelihoods[r.likelihood - 1]} ({r.likelihood}) ×{" "}
                      {impacts[r.impact - 1]} ({r.impact})
                    </small>
                    <RiskSignals risk={r} />
                    {!!r.caseIds?.length && <p><strong>Test cases</strong>{" "}
                      {r.caseIds.map((id) => {
                        const test = cases.find((item) => item.id === id);
                        return test ? "TC-" + id + " · " + test.title : "TC-" + id;
                      }).join(" · ")}</p>}
                    {r.description && <p>{r.description}</p>}
                    <p>
                      <strong>Mitigation</strong>{" "}
                      {r.mitigation || "Not recorded"}
                    </p>
                    {removing === r.id && (
                      <div className="riskActions">
                        Delete {riskCode(r.id)}?
                        <button
                          disabled={busy}
                          onClick={() => remove(undefined)}
                        >
                          Cancel
                        </button>
                        <button
                          disabled={busy}
                          onClick={() =>
                            void commit(
                              rows.filter((row) => row.id !== r.id),
                              "Risk removed",
                            )
                          }
                        >
                          Confirm delete
                        </button>
                      </div>
                    )}
                  </section>
                ))}
              </div>
            </div>
          </div>
        </>
      )}
    </section>
  );
}
