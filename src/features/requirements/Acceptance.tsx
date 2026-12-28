import { Copy, Download } from "lucide-react";
import type { Attempt, Case, Payload } from "../../workspace";
import type { Store } from "./model";
import { browserDownload } from "../StageDownloads";
import { criterionResults } from "./criterionStatus";
import { templates, vagueWords, validateExamples, featureText } from "./criterionTools";
import { CriterionCases } from "./CriterionCases";
import { Examples } from "./Examples";
import { SideEditor } from "../SideEditor";
import { useState } from "react";
import {
  Check,
  ChevronDown,
  ChevronUp,
  Pencil,
  Plus,
  Search,
  Trash2,
} from "lucide-react";
import type { Criterion, Requirement } from "../../workspace";
import { code } from "./model";
import { Picker } from "./Picker";
import "./acceptance.css";

type Props = {
  cases: Case[];
  attempts: Attempt[];
  build?: string;
  file?: Store["file"];
  create: (payload: Payload) => Promise<boolean>;
  items: Requirement[];
  selected?: number;
  select: (id: number) => void;
  writing: (editing: boolean) => void;
  locked: boolean;
  temporary: boolean;
  busy: boolean;
  showDetails: () => void;
  error: string;
  save: (id: number, rows: Criterion[]) => Promise<boolean>;
};
const acCode = (id: number) => "AC-" + String(id).padStart(3, "0");
const count = (r: Requirement) =>
  (r.criteria?.length ?? 0) + (r.acceptance?.trim() ? 1 : 0);
const steps = ["given", "when", "then"] as const;
const hints = {
  given: "The user has a verified account",
  when: "They sign in with valid credentials",
  then: "The account overview opens",
  text: "Describe one observable outcome.",
};
function blank(rows: Criterion[]): Criterion {
  return {
    id: Math.max(0, ...rows.map((row) => row.id)) + 1,
    format: "Text",
    text: "",
    given: "",
    when: "",
    then: "",
  };
}
export function Acceptance({
  cases, attempts, build, create, file,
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
}: Props) {
  const [linking, link] = useState<number>();
  const [view, setView] = useState("");
  const [exportError, setExportError] = useState("");
  const [exporting, setExporting] = useState(false);
  const getResult = criterionResults(cases, attempts, build);
  const [query, search] = useState("");
  const [missing, filter] = useState(false);
  const [draft, setDraft] = useState<Criterion>();
  const [editingId, lock] = useState<number>();
  const [removing, remove] = useState<string>();
  const [notice, notify] = useState<{ id: number; message: string }>();
  const active = items.filter((r) => !r.archived);
  const covered = active.filter(count).length;
  const visible = active.filter(
    (r) =>
      (!missing || !count(r)) &&
      (code(r.id) + " " + r.title)
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
  );
  const record =
    editingId !== undefined
      ? active.find((r) => r.id === editingId)
      : (visible.find((r) => r.id === selected) ?? visible[0]);
  const rows = record?.criteria ?? [];
  const outcomes = new Map(rows.map((row) => [row.id, getResult(row)]));
  const result = (row: Criterion) => outcomes.get(row.id)!;
  const linkedRow = rows.find((row) => row.id === linking);
  const blocked = busy || !!draft || !!linkedRow || exporting;
  function openCases(row?: Criterion) {
    link(row?.id);
    lock(row ? record?.id : undefined);
    writing(!!row);
    remove(undefined);
    if (record) select(record.id);
  }
  async function downloadFeature(requirement: Requirement) {
    setExporting(true);
    setExportError("");
    try {
      const filename = code(requirement.id) + ".feature";
      const contents = featureText(requirement);
      if (file) {
        if (!await file("download_stage", { filename, contents })) return;
      } else browserDownload(filename, contents, "text/plain;charset=utf-8");
      notify({ id: requirement.id, message: "Exported " + filename });
    } catch (e) {
      setExportError(String(e));
    } finally {
      setExporting(false);
    }
  }
  function edit(value?: Criterion) {
    setDraft(value);
    link(undefined);
    lock(value ? record?.id : undefined);
    writing(!!value);
    remove(undefined);
    notify(undefined);
    if (record) select(record.id);
  }
  async function commit(next: Criterion[], message: string) {
    if (busy || locked || !record) return;
    if (await save(record.id, next)) {
      edit();
      filter(false);
      setView("");
      notify({ id: record.id, message });
    }
  }
  function submit() {
    if (!draft || exampleError || busy || locked) return;
    const clean = { ...draft };
    for (const key of [...steps, "text"] as const)
      clean[key] = clean[key].trim();
    if (clean.format === "Text") {
      clean.given = clean.when = clean.then = "";
      delete clean.examples;
    }
    else clean.text = "";
    const next = rows.some((r) => r.id === clean.id)
      ? rows.map((r) => (r.id === clean.id ? clean : r))
      : [...rows, clean];
    void commit(next, acCode(clean.id) + " saved");
  }
  function move(index: number, by: number) {
    const next = rows.slice();
    next.splice(index + by, 0, ...next.splice(index, 1));
    void commit(next, "Order saved");
  }
  const fields = draft?.format === "Text" ? (["text"] as const) : steps;
  const exampleError = draft?.format === "Gherkin" ? validateExamples(draft) : "";
  const warnings = draft ? vagueWords(draft) : [];
  const shown = (row: Criterion) => {
    const outcome = result(row);
    if (view === "No test cases") return !outcome.linked;
    if (view === "Needs retest") return outcome.stale;
    return !view || view === outcome.status;
  };
  const oversized =
    draft &&
    fields.some((key) => new TextEncoder().encode(draft[key]).length > 4096);
  return (
    <section className="acPage">
      <div className="reqHeader">
        <h1>Acceptance Criteria</h1>
        {record && !locked && (
          <button
            disabled={blocked || rows.length >= 100}
            className="primary"
            onClick={() => edit(blank(rows))}
          >
            <Plus />
            Add criterion
          </button>
        )}
      </div>
      <div className="contextLine">
        {temporary
          ? "Temporary workspace · Changes are lost on reload."
          : locked
            ? "Read only"
            : "Saved locally"}
      </div>
      {!active.length ? (
        <div className="reqEmpty">
          <h2>No active requirements</h2>
          <p>
            Create or restore a requirement in Details to define its acceptance
            criteria.
          </p>
          <button onClick={showDetails}>Open Details</button>
        </div>
      ) : (
        <>
          <div className="acCoverage">
            <span>
              Requirements with criteria · {covered} of {active.length}
            </span>
            <progress
              aria-label="Requirements with criteria"
              value={covered}
              max={active.length}
            />
            <button
              className="filterToggle"
              disabled={blocked}
              aria-pressed={missing}
              onClick={() => {
                filter(!missing);
                notify(undefined);
                remove(undefined);
              }}
            >
              {missing
                ? "Show all"
                : active.length - covered + " without criteria"}
            </button>
          </div>
          <div className="acLayout">
            <div className="acIndex">
              <label className="reqSearch">
                <Search />
                <input
                  disabled={blocked}
                  type="search"
                  aria-label="Find requirement"
                  value={query}
                  onChange={(e) => {
                    search(e.target.value);
                    notify(undefined);
                    remove(undefined);
                  }}
                  placeholder="Find requirement…"
                />
              </label>
              <div>
                {visible.map((r) => (
                  <button
                    disabled={blocked}
                    key={r.id}
                    aria-current={record?.id === r.id ? "true" : undefined}
                    onClick={() => {
                      select(r.id);
                      setView("");
                      setExportError("");
                      remove(undefined);
                      notify(undefined);
                    }}
                  >
                    <small>{code(r.id)}</small>
                    <span title={r.title}>{r.title}</span>
                    <small>{count(r)}</small>
                  </button>
                ))}
              </div>
            </div>
            {!record ? (
              <p>No matching requirements.</p>
            ) : (
              <article key={record.id} className="acWork">
                <small>
                  {code(record.id)} · {record.status}
                </small>
                <h2>{record.title}</h2>
                {record.description && (
                  <details>
                    <summary>Requirement description</summary>
                    <p>{record.description}</p>
                  </details>
                )}
                {exportError && <p role="alert">{exportError}</p>}
                {error && <div role="alert">{error}</div>}
                {!!rows.length && <div className="acLine acResults">
                  <Picker label="Execution status" value={view} placeholder="All criteria"
                    disabled={blocked} options={["Passed", "Failed", "Blocked", "Not tested", "No test cases", "Needs retest"]}
                    onChange={setView} />
                  {view && <button disabled={blocked} onClick={() => setView("")}>Clear filter</button>}
                  <small>{rows.filter((row) => result(row).linked).length} of {rows.length} linked to tests</small>
                  {rows.some((row) => row.format === "Gherkin") &&
                    <button disabled={blocked} onClick={() => void downloadFeature(record)}
                      title="Export Given / When / Then criteria for this requirement">
                      <Download /> Export .feature
                    </button>}
                </div>}
                {view && !rows.some(shown) && <p>No matching criteria.</p>}
                {linkedRow && <CriterionCases criterion={linkedRow} requirement={record}
                  cases={cases} error={error} locked={locked} busy={busy} close={() => openCases()}
                  saveLinks={async (caseIds) => {
                    const ok = await save(record.id, rows.map((row) => row.id === linkedRow.id ? { ...row, caseIds } : row));
                    if (ok) { openCases(); setView(""); }
                    return ok;
                  }}
                  create={async (payload) => {
                    const ok = await create(payload);
                    if (ok) { openCases(); setView(""); }
                    return ok;
                  }} />}
                {notice?.id === record.id && (
                  <small role="status">
                    <Check /> {notice.message}
                  </small>
                )}
                {draft && (
                  <SideEditor
                    title={
                      rows.some((row) => row.id === draft.id)
                        ? "Edit criterion"
                        : "Add criterion"
                    }
                    busy={busy}
                    close={() => edit()}
                    error={error}
                  >
                    <p>
                      {code(record.id)} · {record.title}
                    </p>
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        submit();
                      }}
                    >
                      <div className="acLine">
                        <b>{acCode(draft.id)}</b>
                        <Picker
                          label="Criterion format"
                          value={draft.format}
                          options={["Text", "Gherkin"]}
                          display={(v) =>
                            v === "Gherkin"
                              ? "Given / When / Then"
                              : "Plain text"
                          }
                          disabled={busy}
                          onChange={(v) =>
                            setDraft({
                              ...draft,
                              format: v as Criterion["format"],
                            })
                          }
                        />
                      </div>
                      {!rows.some((row) => row.id === draft.id) && (
                        <Picker label="Criterion template" value="" placeholder="Use a template…"
                          options={Object.keys(templates)} disabled={busy}
                          onChange={(name) => {
                            if (!templates[name]) return;
                            if ((draft.examples?.length || [draft.text, draft.given, draft.when, draft.then].some(Boolean))
                              && !window.confirm("Replace this draft with the selected template?")) return;
                            setDraft({ ...templates[name], id: draft.id });
                          }} />
                      )}
                      {fields.map((key, i) => (
                        <label key={key}>
                          {key === "text"
                            ? "Expected behavior"
                            : key[0].toUpperCase() + key.slice(1)}
                          <textarea
                            disabled={busy}
                            required
                            rows={key === "text" ? 4 : 2}
                            autoFocus={i === 0}
                            placeholder={hints[key]}
                            value={draft[key]}
                            onChange={(e) =>
                              setDraft({ ...draft, [key]: e.target.value })
                            }
                          />
                        </label>
                      ))}
                      {warnings.length > 0 && <small className="acWarning">
                        Clarify “{warnings.join("”, “")}” with a measurable limit or observable outcome.
                      </small>}
                      {draft.format === "Gherkin" && (
                        <fieldset disabled={busy} className="outlineFields">
                          <small>Use placeholders like {"<email>"} in steps and fictional data in examples.</small>
                          {draft.examples?.length ? <Examples rows={draft.examples}
                            change={(examples) => setDraft({ ...draft, examples: examples.length ? examples : undefined })} />
                            : <button type="button" onClick={() => {
                              const names = [...new Set(steps.flatMap((step) =>
                                Array.from(draft[step].matchAll(/<([^<>\n]+)>/g), (match) => match[1])))];
                              const headers = names.length ? names.slice(0, 10) : ["email"];
                              setDraft({ ...draft, examples: [headers, headers.map(() => "")] });
                            }}>Add Scenario Outline</button>}
                        </fieldset>
                      )}
                      {exampleError && <small role="alert">{exampleError}</small>}
                      {oversized && (
                        <small role="alert">
                          Maximum 4,096 bytes per field.
                        </small>
                      )}
                      <div className="acActions">
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => edit()}
                        >
                          Cancel
                        </button>
                        <button
                          className="primary"
                          disabled={
                            busy ||
                            !!exampleError || oversized ||
                            fields.some((key) => !draft[key].trim())
                          }
                        >
                          Save criterion
                        </button>
                      </div>
                    </form>
                  </SideEditor>
                )}
                {!draft && !count(record) && (
                  <div className="acBlank">
                    <h2>No criteria yet</h2>
                    <p>
                      Describe the outcome that would make this requirement
                      acceptable. Use plain text or Given / When / Then.
                    </p>
                  </div>
                )}
                {record.acceptance?.trim() && (
                  <section className="acRow">
                    <small>Original acceptance text</small>
                    <p>{record.acceptance}</p>
                  </section>
                )}
                {rows.map((row, i) =>
                  row.id === draft?.id || !shown(row) ? null : (
                    <section className="acRow" key={row.id}>
                      <div className="acLine">
                        <div className="acLine">
                          <b>{acCode(row.id)}</b>
                          <span className="acOutcome" data-status={result(row).status}>{result(row).status}</span>
                          {result(row).stale && <small className="acWarning">Needs retest</small>}
                          <button disabled={blocked} onClick={() => openCases(row)}
                            aria-label={"Test cases for " + acCode(row.id)}>
                            {result(row).linked ? result(row).linked + (result(row).linked === 1 ? " test case" : " test cases") : locked ? "No test cases" : "Link or create test case"}
                          </button>
                        </div>
                        {!locked && (
                          <div className="acActions">
                            <button
                              disabled={blocked || i === 0}
                              aria-label={"Move up " + acCode(row.id)}
                              onClick={() => move(i, -1)}
                            >
                              <ChevronUp />
                            </button>
                            <button
                              disabled={blocked || i === rows.length - 1}
                              aria-label={"Move down " + acCode(row.id)}
                              onClick={() => move(i, 1)}
                            >
                              <ChevronDown />
                            </button>
                            <button
                              disabled={blocked}
                              aria-label={"Edit " + acCode(row.id)}
                              onClick={() => edit(row)}
                            >
                              <Pencil />
                            </button>
                            <button disabled={blocked || rows.length >= 100}
                              aria-label={"Duplicate " + acCode(row.id)} title="Duplicate criterion"
                              onClick={() => edit({ ...row, id: blank(rows).id, caseIds: [] })}>
                              <Copy />
                            </button>
                            <button
                              disabled={blocked}
                              aria-label={"Delete " + acCode(row.id)}
                              onClick={() => remove(record.id + "-" + row.id)}
                            >
                              <Trash2 />
                            </button>
                          </div>
                        )}
                      </div>
                      {row.format === "Text" ? (
                        <p>{row.text}</p>
                      ) : (
                        steps.map((key) => (
                          <p className="acStep" key={key}>
                            <strong>{key}</strong>
                            {row[key]}
                          </p>
                        ))
                      )}
                      {!!row.examples?.length && <details>
                        <summary>Examples · {row.examples.length - 1}</summary>
                        <Examples rows={row.examples} />
                      </details>}
                      {removing === record.id + "-" + row.id && (
                        <div className="acActions">
                          Delete this criterion?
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
                                rows.filter((r) => r.id !== row.id),
                                "Criterion removed",
                              )
                            }
                          >
                            Confirm delete
                          </button>
                        </div>
                      )}
                    </section>
                  ),
                )}
              </article>
            )}
          </div>
        </>
      )}
    </section>
  );
}
