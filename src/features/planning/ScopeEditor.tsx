import { useState } from "react";
import { Save } from "lucide-react";
import type { Scope } from "../../workspace";
import { code, type RecordSet } from "../requirements/model";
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
  ["excluded", "Out of scope", "What is excluded from this cycle and why?"],
  [
    "assumptions",
    "Assumptions & constraints",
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
  const baseline = data.scope ?? empty;
  const value = draft ?? baseline;
  const active = data.items.filter((r) => !r.archived);
  const selected = new Set(value.requirements);
  const ids = active.filter((r) => selected.has(r.id)).map((r) => r.id);
  const term = query.trim().toLowerCase();
  const rows = active.filter((r) =>
    [code(r.id), r.title, r.module, r.feature].some((s) =>
      s?.toLowerCase().includes(term),
    ),
  );
  const tooLong = sections.find(
    ([key]) => new TextEncoder().encode(value[key]).length > 4096,
  );
  const disabled = busy || data.locked;
  const valid = !!draft && !!value.objectives.trim() && !tooLong;
  function edit(patch: Partial<Scope>) {
    confirm(false);
    const next = { ...value, ...patch };
    change(
      JSON.stringify(next) === JSON.stringify(baseline) ? undefined : next,
    );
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
      {(error || tooLong) && (
        <p role="alert">
          {tooLong ? tooLong[1] + " exceeds 4096 bytes." : error}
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
          {ids.length !== selected.size && (
            <p>
              Archived requirements are hidden and will be unlinked on save.
            </p>
          )}
          {active.length === 0 ? (
            <p>You can save objectives now and link requirements later.</p>
          ) : (
            <>
              <input
                type="search"
                aria-label="Search requirements"
                placeholder="Search by ID, title, module or feature…"
                value={query}
                onChange={(e) => search(e.target.value)}
              />
              {rows.length === 0 && <p>No matching requirements.</p>}
              {rows.map((r) => (
                <label key={r.id}>
                  <input
                    type="checkbox"
                    disabled={disabled}
                    checked={selected.has(r.id)}
                    onChange={(e) => {
                      if (e.target.checked) selected.add(r.id);
                      else selected.delete(r.id);
                      edit({
                        requirements: [...selected].sort((a, b) => a - b),
                      });
                    }}
                  />
                  <small>{code(r.id)}</small>
                  <span>{r.title}</span>
                </label>
              ))}
            </>
          )}
        </section>
      </div>
    </form>
  );
}
