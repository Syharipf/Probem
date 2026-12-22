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
  const blocked = busy || !!draft;
  function edit(value?: Criterion) {
    setDraft(value);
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
      notify({ id: record.id, message });
    }
  }
  function submit() {
    if (!draft) return;
    const clean = { ...draft };
    for (const key of [...steps, "text"] as const)
      clean[key] = clean[key].trim();
    if (clean.format === "Text") clean.given = clean.when = clean.then = "";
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
                {error && <div role="alert">{error}</div>}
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
                            oversized ||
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
                  row.id === draft?.id ? null : (
                    <section className="acRow" key={row.id}>
                      <div className="acLine">
                        <b>{acCode(row.id)}</b>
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
