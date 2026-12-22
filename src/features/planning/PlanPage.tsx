import { SideEditor } from "../SideEditor";
import { useState, useId } from "react";
import { Plus, ChevronRight, Trash2 } from "lucide-react";
import { Picker } from "../requirements/Picker";
import { code, type RecordSet } from "../requirements/model";
import { riskCode, score } from "../requirements/riskModel";
import {
  sections,
  characteristics,
  required,
  validateRow,
  type PlanRow,
  type PlanSection,
} from "./sections";
import "./plan.css";

export type Draft = { index: number; row: PlanRow; initial: PlanRow };
type Props = {
  section: PlanSection;
  data: RecordSet;
  draft?: Draft;
  change: (draft?: Draft) => void;
  busy: boolean;
  temporary: boolean;
  error: string;
  save: (rows: PlanRow[]) => Promise<void>;
};
function summary(section: PlanSection, rows: PlanRow[]) {
  const count = (status: string) =>
    rows.filter((r) => r.status === status).length;
  switch (section) {
    case "resources": {
      const sum = (key: string) =>
        rows.reduce((s, r) => s + Number(r[key] || 0), 0);
      const hours = sum("hours"),
        allocated = sum("capacity");
      return [
        hours.toLocaleString() + " h estimated",
        allocated.toLocaleString() + " h allocated",
        rows.some((r) => !r.capacity)
          ? "Incomplete capacity"
          : Math.max(0, hours - allocated).toLocaleString() + " h shortfall",
      ];
    }
    case "schedule":
      return [
        count("Done") + " completed",
        count("Blocked") + " blocked",
        rows.map((r) => r.start).sort()[0] +
          " – " +
          rows
            .map((r) => r.due)
            .sort()
            .at(-1),
      ];
    case "deliverables":
      return [
        count("In review") + " in review",
        count("Accepted") + " accepted",
      ];
    case "criteria":
      return [
        ...["Entry", "Exit"].map((phase) => {
          const list = rows.filter((r) => r.phase === phase);
          return (
            phase +
            " · " +
            list.filter((r) => r.status === "Met").length +
            "/" +
            list.length +
            " met"
          );
        }),
        count("Waived") + " waived",
      ];
    case "quality":
      return [
        rows.length + "/9 reviewed",
        rows.filter((r) => r.decision === "Include").length + " included",
        rows.filter((r) => r.decision === "Exclude").length + " excluded",
      ];
    case "mitigation":
      return [
        count("Done") + " completed",
        count("Blocked") + " blocked",
        new Set(rows.map((r) => r.risk).filter(Boolean)).size + " linked risks",
      ];
    case "types":
      return [
        new Set(rows.map((r) => r.title)).size + " test types",
        new Set(rows.map((r) => r.level)).size + " levels",
      ];
    case "techniques":
      return [
        new Set(rows.map((r) => r.title)).size + " techniques",
        new Set(rows.map((r) => r.basis)).size + " test bases",
      ];
  }
}
function Timeline({ rows, row }: { rows: PlanRow[]; row: PlanRow }) {
  const day = 86400000;
  const min = Math.min(...rows.map((r) => Date.parse(r.start)));
  const range = Math.max(...rows.map((r) => Date.parse(r.due))) + day - min;
  return (
    <span className="planTrack">
      <i
        style={{
          marginLeft: ((Date.parse(row.start) - min) / range) * 100 + "%",
          width:
            ((Date.parse(row.due) + day - Date.parse(row.start)) / range) *
              100 +
            "%",
        }}
      />
    </span>
  );
}
export function PlanPage({
  section,
  data,
  draft,
  change,
  busy,
  temporary,
  error,
  save,
}: Props) {
  const prefix = useId();
  const [query, search] = useState("");
  const [deleting, remove] = useState(false);
  const spec = sections[section];
  const rows = data.planning?.[section] ?? [];
  const locked = data.locked || busy;
  const quality = section === "quality";
  const risks =
    section === "mitigation"
      ? data.items
          .flatMap((req) =>
            (req.risks ?? []).map((r) => ({
              key: req.id + ":" + r.id,
              label: code(req.id) + " / " + riskCode(r.id) + " · " + r.title,
              archived: req.archived,
              r,
            })),
          )
          .sort((a, b) => score(b.r) - score(a.r))
      : [];
  const riskLabel = (id: string) =>
    risks.find((r) => r.key === id)?.label ?? id;
  const risk = risks.find((r) => r.key === draft?.row.risk);
  const missing = risks.filter(
    (r) =>
      !r.archived &&
      !rows.some((row) => row.risk === r.key) &&
      ["Open", "Mitigating"].includes(r.r.status),
  );
  function open(index = -1, initial: PlanRow = {}) {
    remove(false);
    const defaults = Object.fromEntries(
      spec.fields.map((f) => [
        f.key,
        ["status", "phase", "decision"].includes(f.key)
          ? (f.options?.[0] ?? "")
          : "",
      ]),
    );
    const row = { ...defaults, ...rows[index], ...initial };
    change({ index, row, initial: row });
  }
  const issue =
    draft &&
    (validateRow(section, draft.row, rows[draft.index]) ??
      (draft.row.risk && !risk
        ? "This risk no longer exists. Select a different risk."
        : undefined));
  const entries = quality
    ? characteristics.map((title) => {
        const index = rows.findIndex((r) => r.title === title);
        const legacy = data.quality?.[title];
        return {
          index,
          row: rows[index] ?? {
            title,
            notes: legacy ?? "",
            decision: legacy ? "Exclude" : "Include",
          },
        };
      })
    : rows.map((row, index) => ({ row, index }));
  if (section === "schedule")
    entries.sort((a, b) => a.row.start.localeCompare(b.row.start));
  const results = entries.filter(({ row }) =>
    [...Object.values(row), riskLabel(row.risk)].some((s) =>
      s?.toLowerCase().includes(query.trim().toLowerCase()),
    ),
  );
  const limit = rows.length >= 200;
  return (
    <section className="register planPage">
      <div className="reqHeader">
        <h1>{spec.title}</h1>
        {!quality && !draft && !data.locked && (
          <button
            className="primary"
            disabled={busy || limit}
            onClick={() => open()}
          >
            <Plus size={15} />
            Add {spec.noun}
          </button>
        )}
      </div>
      <div className="contextLine">
        Revision {data.revision}
        {temporary ? " · Session only" : ""}
        {data.locked ? " · Read only" : ""}
        {limit ? " · Limit of 200 entries reached" : ""}
      </div>
      <p>{spec.description}</p>
      {(rows.length > 0 || quality) && (
        <div className="planStats">
          {summary(section, rows).map((label) => (
            <span key={label}>{label}</span>
          ))}
        </div>
      )}
      {error && <p role="alert">{error}</p>}
      {draft && (
        <SideEditor
          title={draft.index < 0 ? "Add " + spec.noun : spec.title}
          busy={busy}
          close={() => {
            remove(false);
            change();
          }}
          error={error}
        >
          <form
            className="planEdit"
            onSubmit={async (e) => {
              e.preventDefault();
              if (locked || deleting || issue) return;
              const row = Object.fromEntries(
                Object.entries(draft.row).map(([key, v]) => [key, v.trim()]),
              );
              if (quality && row.decision === "Exclude") delete row.measure;
              const next = rows.slice();
              next[draft.index < 0 ? rows.length : draft.index] = row;
              await save(next);
              search("");
            }}
          >
            <div className="planFields">
              {spec.fields.map((f) => {
                if (f.key === "measure" && draft.row.decision === "Exclude")
                  return null;
                const update = (v: string) => {
                  remove(false);
                  change({ ...draft, row: { ...draft.row, [f.key]: v } });
                };
                const value = draft.row[f.key] ?? "";
                const mandatory = required(f, draft.row);
                const riskField = f.key === "risk";
                const id = prefix + "-" + f.key;
                return (
                  <div
                    key={f.key}
                    className={
                      f.kind === "notes" || f.key === "evidence"
                        ? "planWide"
                        : ""
                    }
                  >
                    <label htmlFor={f.options ? undefined : id}>
                      {f.label}
                      {mandatory && <span aria-hidden="true"> *</span>}
                    </label>
                    {f.options ? (
                      <Picker
                        label={f.label}
                        value={value}
                        options={
                          riskField
                            ? risks.filter((r) => !r.archived).map((r) => r.key)
                            : f.options
                        }
                        disabled={locked || (quality && f.key === "title")}
                        clear={riskField}
                        placeholder={
                          riskField ? "Project risk · Unlinked" : "Select…"
                        }
                        display={riskField ? riskLabel : undefined}
                        searchable={riskField || f.options.length > 6}
                        onChange={update}
                      />
                    ) : f.kind === "notes" ? (
                      <textarea
                        id={id}
                        rows={3}
                        disabled={locked}
                        placeholder={f.hint}
                        required={mandatory}
                        value={value}
                        onChange={(e) => update(e.target.value)}
                      />
                    ) : (
                      <input
                        id={id}
                        autoFocus={f.key === "title"}
                        disabled={locked}
                        required={mandatory}
                        inputMode={f.kind === "hours" ? "decimal" : undefined}
                        type={f.kind === "date" ? "date" : "text"}
                        placeholder={f.hint}
                        value={value}
                        onChange={(e) => update(e.target.value)}
                      />
                    )}
                    {riskField && risk && (
                      <small>
                        {risk.archived ? "Archived · " : ""}
                        {risk.r.status} · {score(risk.r)}/25 ·{" "}
                        {risk.r.mitigation || risk.r.description}
                      </small>
                    )}
                  </div>
                );
              })}
            </div>
            <footer>
              {draft.index >= 0 && !data.locked && (
                <button
                  type="button"
                  className="planDelete"
                  disabled={busy}
                  onClick={() =>
                    deleting
                      ? void save(rows.filter((_, i) => i !== draft.index))
                      : remove(true)
                  }
                >
                  <Trash2 size={14} />
                  {deleting ? "Confirm deletion" : "Delete"}
                </button>
              )}
              <small role="status">
                {deleting ? "Delete this " + spec.noun + "?" : !locked && issue}
              </small>
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  remove(false);
                  change();
                }}
              >
                {data.locked ? "Close" : "Cancel"}
              </button>
              {!data.locked && !deleting && (
                <button className="primary" disabled={busy || !!issue}>
                  Save {spec.noun}
                </button>
              )}
            </footer>
          </form>
        </SideEditor>
      )}

      {entries.length > 0 && (
        <input
          className="planSearch"
          type="search"
          placeholder="Search this list…"
          aria-label="Search this list"
          value={query}
          onChange={(e) => search(e.target.value)}
        />
      )}
      <div className="stageCard recordCard">
        {results.length > 0 && (
          <div className="recordLine recordHead">
            <span>Title</span>
            <span>Details</span>
            <span>
              {(
                {
                  resources: "Hours",
                  techniques: "Coverage",
                  quality: "Decision",
                  types: "Level",
                } as Record<string, string>
              )[section] ?? "Status"}
            </span>
          </div>
        )}
        {results.map(({ index, row }) => {
          const detail = [
            row.phase,
            row.owner,
            row.basis,
            row.risk && riskLabel(row.risk),
            row.start,
            row.due,
          ]
            .filter(Boolean)
            .join(" · ");
          const state = quality
            ? index < 0
              ? "Not reviewed"
              : row.decision
            : row.status ||
              row.level ||
              row.coverage ||
              (row.hours ? row.hours + " h" : "");
          return (
            <button
              className="recordLine"
              key={quality ? row.title : index}
              disabled={!!draft || busy || (index < 0 && data.locked)}
              onClick={() => open(index, row)}
            >
              <span>
                <strong>{row.title}</strong>
                {section === "schedule" && <Timeline rows={rows} row={row} />}
              </span>
              <span
                className="recordDetail"
                title={detail || row.measure || row.notes}
              >
                {detail || row.measure || row.notes || "—"}
              </span>
              <span
                className={row.status || quality ? "recordStatus" : undefined}
                data-result={state}
              >
                {state || "—"}
              </span>
              <ChevronRight size={15} />
            </button>
          );
        })}
        {!results.length && (
          <p className="planEmpty">
            {query ? "No matches." : "No entries yet."}
          </p>
        )}
      </div>
      {missing.length > 0 && (
        <>
          <section className="stageCard">
            <h2>Open risks without an action</h2>
            {missing.map(({ key, label, r }) => (
              <button
                key={key}
                className="planLine"
                disabled={!!draft || locked || limit}
                onClick={() => open(-1, { risk: key, notes: r.mitigation })}
              >
                <span>
                  {label}
                  <small>{r.mitigation || r.description}</small>
                </span>
                <span>{score(r)}/25</span>
                <Plus size={15} />
              </button>
            ))}
          </section>
        </>
      )}
    </section>
  );
}
