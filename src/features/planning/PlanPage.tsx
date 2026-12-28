import { RecordEmpty } from "../Records";
import { SideEditor } from "../SideEditor";
import { useState, useId } from "react";
import { Plus, ChevronRight, Trash2, Search } from "lucide-react";
import { Picker } from "../requirements/Picker";
import { code, dateLabel, type RecordSet } from "../requirements/model";
import { riskCode, score } from "../requirements/riskModel";
import type { Payload } from "../../workspace";
import { TechniqueEditor } from "./TechniqueEditor";
import { evaluatePlanningCriteria } from "./criteria";
import { effort, estimateHours, links, rowSignals, suggestedTypes } from "./insights";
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
  createCase?: (payload: Payload) => Promise<boolean>;
  reportDraft?: (stage: string) => void;
  reviewCriteria?: boolean;
  approveWaiver?: boolean;
};
const reviewFields = ["status","evidence","waiverBy","waiverReason","waiverUntil"];
const techniqueFields = ["techniqueRequirement","techniqueDesign","targetCount"];
function summary(section: PlanSection, rows: PlanRow[]) {
  const count = (status: string) =>
    rows.filter((r) => r.status === status).length;
  switch (section) {
    case "resources": {
      const sum = (key: string) =>
        rows.reduce((s, r) => s + Number(r[key] || 0), 0);
      const hours = sum("hours"),
        allocated = sum("capacity");
      const reserve = sum("retestHours") + sum("regressionHours");
      return [
        (hours + reserve).toLocaleString() + " h planned",
        allocated.toLocaleString() + " h allocated",
        sum("actualHours").toLocaleString() + " h actual",
        reserve.toLocaleString() + " h reserved",
        rows.some((r) => !r.capacity)
          ? "Incomplete capacity"
          : Math.max(0, hours + reserve - allocated).toLocaleString() + " h shortfall",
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
        ...["Entry", "Exit", "Suspend", "Resume"].map((phase) => {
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
function MitigationTest({row, createCase}: {row: PlanRow; createCase: NonNullable<Props["createCase"]>}) {
  const [expected, expect] = useState("");
  const [saving, setSaving] = useState(false);
  const [notice, notify] = useState("");
  const [req, riskId] = (row.risk ?? "").split(":").map(Number);
  if (!req || !riskId) return null;
  return <details className="planCaseDraft">
    <summary>Draft verification test case</summary>
    <p>{row.title}</p>
    <label>Expected outcome<textarea value={expected} rows={2}
      onChange={e=>expect(e.target.value)} /></label>
    <button type="button" disabled={saving || !expected.trim()} onClick={async()=>{
      setSaving(true);
      try {
        if (await createCase({req,riskId,title:row.title,expected:expected.trim(),gate:"optional",key:crypto.randomUUID(),
          steps:row.notes || undefined})) {
          expect("");
          notify("Test case linked to the registered risk.");
        }
      } finally { setSaving(false); }
    }}>Create linked test case</button>
    {notice && <small role="status">{notice}</small>}
  </details>;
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
  createCase,
  reportDraft,
  reviewCriteria,
  approveWaiver,
}: Props) {
  const prefix = useId();
  const [query, search] = useState("");
  const [deleting, remove] = useState(false);
  const spec = sections[section];
  const rows = data.planning?.[section] ?? [];
  const reviewOnly = data.locked && reviewCriteria && section === "criteria";
  const locked = busy || data.locked && !reviewOnly;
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
  const evaluated = section === "criteria" ? evaluatePlanningCriteria(data.workspace.state) : [];
  const suggestions = section === "types" ? suggestedTypes(data) : [];
  const labels = {
    requirements: new Map(data.items.filter(r => !r.archived && (!quality || r.kind === "Non-Functional"))
      .map(r => [String(r.id), code(r.id) + " · " + r.title])),
    cases: new Map(data.cases.map(c => [String(c.id), "TC-" + c.id + " · " + c.title])),
    types: new Map((data.planning?.types ?? []).filter(r=>r.id).map(r=>[r.id, r.title + " · " + r.level])),
    dependencies: new Map(rows.filter(r=>r.id && r.id !== draft?.row.id).map(r=>[r.id,r.title])),
    environments: new Map((data.workspace.state.catalog?.configuration ?? []).map(r=>[r.id,r.title])),
  };
  const estimate = draft && section === "resources"
    ? estimateHours(rows.filter((_,i)=>i!==draft.index),Number(draft.row.caseCount || data.cases.length)) : undefined;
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
    if (index < 0) row.id = crypto.randomUUID();
    change({ index, row: section === "schedule" ? { ...row, shiftReason: "" } : row, initial: row });
  }
  const issue =
    draft &&
    (validateRow(section, draft.row, rows[draft.index]) ??
      (draft.row.status === "Waived" && !approveWaiver &&
        reviewFields.some(k=>(draft.row[k]??"")!==(rows[draft.index]?.[k]??""))
        ? "A QA Lead must approve the waiver." : undefined) ??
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
        {!quality && !draft && !data.locked && rows.length > 0 && (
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
        {reviewOnly ? " · Criteria review" : data.locked ? " · Read only" : ""}
        {limit ? " · Limit of 200 entries reached" : ""}
      </div>
      <p>{spec.description}</p>
      {(rows.length > 0 || quality) && (
        <div className="planStats">
          {summary(section, section === "criteria" ? evaluated.map(c=>({...c.row,status:c.status})) : rows).map((label, index) => (
            <span key={index}>{label}</span>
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
              if (quality && row.decision === "Exclude")
                for (const key of ["measure","metric","operator","threshold"]) delete row[key];
              if (section === "schedule" && !row.shiftReason && draft.initial.shiftReason)
                row.shiftReason = draft.initial.shiftReason;
              const next = rows.slice();
              next[draft.index < 0 ? rows.length : draft.index] = reviewOnly
                ? { ...rows[draft.index], ...Object.fromEntries(reviewFields.map(key=>[key,row[key]??""])) }
                : row;
              await save(next);
              search("");
            }}
          >
            <div className="planFields">
              {spec.fields.map((f) => {
                if (quality && draft.row.decision === "Exclude" &&
                  ["measure","metric","operator","threshold"].includes(f.key))
                  return null;
                if (section === "techniques" && techniqueFields.includes(f.key)) return null;
                if (reviewOnly && !reviewFields.includes(f.key)) return null;
                if (f.key.startsWith("waiver") && draft.row.status !== "Waived") return null;
                if (["operator","threshold"].includes(f.key) && (!draft.row.metric || draft.row.metric === "Manual")) return null;
                const update = (v: string) => {
                  remove(false);
                  change({ ...draft, row: { ...draft.row, [f.key]: v } });
                };
                const value = draft.row[f.key] ?? "";
                const mandatory = required(f, draft.row);
                const riskField = f.key === "risk";
                const id = prefix + "-" + f.key;
                const linkLabels = f.kind && f.kind in labels ? labels[f.kind as keyof typeof labels] : undefined;
                return (
                  <div
                    key={f.key}
                    className={
                      f.kind === "notes" || f.key === "evidence" || linkLabels
                        ? "planWide"
                        : ""
                    }
                  >
                    <label htmlFor={f.options || linkLabels ? undefined : id}>
                      {f.label}
                      {mandatory && <span aria-hidden="true"> *</span>}
                    </label>
                    {linkLabels ? <div className="planLinks">
                      <Picker label={f.label} value="" placeholder="Add link" searchable
                        options={[...linkLabels.keys()].filter(key=>!links(value).includes(key))}
                        disabled={locked} display={key=>linkLabels.get(key)??key}
                        onChange={v=>update([...links(value),v].join(","))} />
                      {links(value).map(key=><button key={key} type="button" disabled={locked}
                        aria-label={"Unlink "+(linkLabels.get(key)??key)}
                        onClick={()=>update(links(value).filter(id=>id!==key).join(","))}>{linkLabels.get(key)??key} ×</button>)}
                    </div> : f.options ? (
                      <Picker
                        label={f.label}
                        value={value}
                        options={
                          riskField
                            ? risks.filter((r) => !r.archived).map((r) => r.key)
                            : f.key === "status" && section === "criteria" && !approveWaiver && value !== "Waived"
                              ? f.options.filter(option=>option!=="Waived") : f.options
                        }
                        disabled={locked || (quality && f.key === "title")}
                        clear={riskField || f.optional}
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
                        inputMode={f.kind === "hours" || f.kind === "nonnegative" ? "decimal" : undefined}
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
            {section === "techniques" && <TechniqueEditor row={draft.row} savedRow={rows[draft.index]}
              data={data} disabled={locked} change={row=>change({...draft,row})} createCase={createCase} />}
            {section === "resources" && <div className="planSignals">
              <small>{effort(draft.row).toLocaleString()} h planned incl. reserves · {Number(draft.row.actualHours||0).toLocaleString()} h actual</small>
              {estimate !== undefined && <button type="button" disabled={locked}
                onClick={()=>change({...draft,row:{...draft.row,hours:String(estimate)}})}>Use historical estimate · {estimate} h</button>}
              {estimate === undefined && <small>Add actual hours and case count to a previous allocation for estimate suggestions.</small>}
            </div>}
            {section === "schedule" && draft.row.originalStart && <p>Original schedule · {draft.row.originalStart} – {draft.row.originalDue}</p>}
            {section === "schedule" && draft.initial.shiftReason && <p>Last date change · {draft.initial.shiftReason}</p>}
            {section === "criteria" && draft.index >= 0 && evaluated[draft.index]?.automatic && <p>
              Current result · {evaluated[draft.index].status}
              {" · "}{evaluated[draft.index].actual?.toLocaleString(undefined,{maximumFractionDigits:2}) ?? "No evidence"}
            </p>}
            {section === "deliverables" && <div className="planSignals">
              {draft.row.acceptedAt && <small>Accepted {dateLabel(draft.row.acceptedAt)} · version {draft.row.documentVersion || "unspecified"}</small>}
              <button type="button" disabled={busy || !reportDraft} onClick={()=>reportDraft?.(draft.row.reportStage||"Execution")}>Generate draft report</button>
            </div>}
            {section === "mitigation" && risk && createCase && !locked && (
              rows[draft.index]?.risk === risk.key
                ? <MitigationTest row={rows[draft.index]} createCase={createCase} />
                : <small>Save the mitigation action before creating its verification case.</small>
            )}
            {draft.index >= 0 && rowSignals(section,rows[draft.index],data).map(signal=><small className="planSignal" key={signal}>{signal}</small>)}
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
                {locked && !busy ? "Close" : "Cancel"}
              </button>
              {(!data.locked || reviewOnly) && !deleting && (
                <button className="primary" disabled={busy || !!issue}>
                  Save {spec.noun}
                </button>
              )}
            </footer>
          </form>
        </SideEditor>
      )}

      {suggestions.length > 0 && !draft && !locked && <div className="planSignals">
        {suggestions.map(([title,reason])=><button type="button" key={title} title={reason} disabled={limit}
          onClick={()=>open(-1,{title,level:"System"})}><Plus size={14} /> {title} <small>{reason}</small></button>)}
      </div>}
      {entries.length > 0 && <label className="reqSearch planSearchField">
        <Search />
        <input
          type="search"
          placeholder="Search this list…"
          aria-label="Search this list"
          value={query}
          onChange={(e) => search(e.target.value)}
        />
      </label>}
      <div className="stageCard recordCard scrollRegion" role="region" aria-label={spec.title + " results"} tabIndex={0}>
        {results.length > 0 && (
          <div className="recordLine recordHead scrollHeader">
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
          const evaluation = evaluated[index];
          const signals = rowSignals(section,row,data);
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
            : evaluation?.status || row.status ||
              row.level ||
              row.coverage ||
              (row.hours ? row.hours + " h" : "");
          return (
            <button
              className="recordLine"
              key={quality ? row.title : row.id || index}
              disabled={!!draft || busy || (index < 0 && data.locked)}
              onClick={() => open(index, row)}
            >
              <span>
                <strong>{row.title}</strong>
                {section === "schedule" && <Timeline rows={rows} row={row} />}
                {signals.length > 0 && <small className="planSignal">{signals.join(" · ")}</small>}
              </span>
              <span
                className="recordDetail"
                title={detail || row.measure || row.notes}
              >
                {evaluation?.automatic ? [detail,row.metric,evaluation.actual?.toLocaleString(undefined,{maximumFractionDigits:1}) ?? "No evidence",evaluation.invalidWaiver && "Expired or incomplete waiver"].filter(Boolean).join(" · ")
                : detail || row.measure || row.notes || "—"}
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
          <RecordEmpty
            noun={spec.noun}
            onClear={query.trim() ? () => search("") : undefined}
            onAdd={!quality && !draft && !data.locked ? () => open() : undefined}
            disabled={busy || limit}
          />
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
