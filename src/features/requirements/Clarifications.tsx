import { SideEditor } from "../SideEditor";
import { useState } from "react";
import {
  CircleCheck,
  MessageCircleQuestion,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  Trash2,
} from "lucide-react";
import {
  clarificationStatuses,
  type Clarification,
  type Requirement,
} from "../../workspace";
import { code, dateLabel } from "./model";
import { Picker } from "./Picker";
import "./clarifications.css";

type Props = {
  projectWide?: boolean;
  project?: string;
  items: Requirement[];
  selected?: number;
  select: (id: number) => void;
  writing: (dirty: boolean) => void;
  locked: boolean;
  temporary: boolean;
  busy: boolean;
  showDetails: () => void;
  error: string;
  save: (id: number, rows: Clarification[]) => Promise<boolean>;
};
const number = (q: Clarification) => "Q-" + String(q.id).padStart(3, "0");
function blank(rows: Clarification[]): Clarification {
  return {
    id: Math.max(0, ...rows.map((r) => r.id)) + 1,
    question: "",
    context: "",
    answer: "",
    reference: "",
    status: "Open",
    blocking: false,
  };
}
function QuestionForm({
  draft,
  change,
  save,
  cancel,
  busy,
}: {
  draft: Clarification;
  change: (q: Clarification) => void;
  save: (q: Clarification) => void;
  cancel: () => void;
  busy: boolean;
}) {
  const missing = draft.status !== "Open" && !draft.answer.trim();
  const tooLong = [
    draft.question,
    draft.context,
    draft.answer,
    draft.reference,
  ].some((text) => new TextEncoder().encode(text).length > 4096);
  const valid = draft.question.trim() && !missing && !tooLong;
  return (
    <form
      className="questionForm"
      onSubmit={(e) => {
        e.preventDefault();
        if (valid && !busy)
          save({
            ...draft,
            question: draft.question.trim(),
            context: draft.context.trim(),
            answer: draft.answer.trim(),
            reference: draft.reference.trim(),
          });
      }}
    >
      <fieldset disabled={busy}>
        <div className="questionLine">
          <b>{number(draft)}</b>
          <Picker
            label="Question status"
            value={draft.status}
            options={clarificationStatuses}
            onChange={(v) =>
              change({ ...draft, status: v as Clarification["status"] })
            }
          />
        </div>
        <label>
          Question
          <textarea
            autoFocus
            required
            rows={2}
            placeholder="Which behavior needs clarification?"
            value={draft.question}
            onChange={(e) => change({ ...draft, question: e.target.value })}
          />
        </label>
        <label>
          Context
          <textarea
            rows={2}
            placeholder="Describe the ambiguity or give an example."
            value={draft.context}
            onChange={(e) => change({ ...draft, context: e.target.value })}
          />
        </label>
        <label>
          Answer or decision
          <textarea
            rows={3}
            required={draft.status !== "Open"}
            placeholder="Record the agreed behavior and any exceptions."
            value={draft.answer}
            onChange={(e) => change({ ...draft, answer: e.target.value })}
          />
        </label>
        <label>
          Reference
          <input
            placeholder="Ticket, document or source of the decision"
            value={draft.reference}
            onChange={(e) => change({ ...draft, reference: e.target.value })}
          />
        </label>
        <label className="blockingCheck">
          <input
            type="checkbox"
            checked={draft.blocking}
            onChange={(e) => change({ ...draft, blocking: e.target.checked })}
          />
          Blocks testing until resolved
        </label>
        {missing && (
          <small role="alert">
            Add an answer before marking this question answered or resolved.
          </small>
        )}
        {tooLong && <small role="alert">Maximum 4,096 bytes per field.</small>}
        <div className="reqButtons">
          <button type="button" onClick={cancel}>
            Cancel
          </button>
          <button className="primary" disabled={!valid}>
            Save question
          </button>
        </div>
      </fieldset>
    </form>
  );
}
export function Clarifications({
  projectWide = false,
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
}: Props) {
  const active = items.filter((r) => !r.archived);
  const [editing, setEditing] = useState<{
    id: number;
    draft: Clarification;
    adding: boolean;
  }>();
  const [query, search] = useState("");
  const [status, filter] = useState("");
  const [owner, filterOwner] = useState("");
  const [blocking, onlyBlocking] = useState(false);
  const [deleting, remove] = useState<string>();
  const [notice, notify] = useState("");
  const record = editing
    ? active.find((r) => r.id === editing.id)
    : (active.find(
        (r) => r.id === (projectWide && owner ? +owner : selected),
      ) ?? active[0]);
  const labels = new Map(
    active.map((r) => [String(r.id), code(r.id) + " · " + r.title]),
  );
  const scoped = projectWide ? active : record ? [record] : [];
  const rows = scoped.flatMap((r) =>
    (r.clarifications ?? []).map((q) => ({
      r,
      q,
      key: code(r.id) + " / " + number(q),
    })),
  );
  const unresolved = rows.filter(({ q }) => q.status !== "Resolved");
  const blocks = (q: Clarification) => q.blocking && q.status !== "Resolved";
  const blockers = unresolved.filter(({ q }) => q.blocking);
  const legacy = projectWide ? active.filter((r) => r.questions?.trim()) : [];
  const term = query.trim().toLowerCase();
  const mode = status || (projectWide ? "Unresolved" : "All statuses");
  const shown = rows
    .filter(
      ({ r, q, key }) =>
        (!projectWide || !owner || r.id === +owner) &&
        (!blocking || blocks(q)) &&
        (mode === "All statuses" ||
          (mode === "Unresolved"
            ? q.status !== "Resolved"
            : q.status === mode)) &&
        [key, r.title, q.question, q.context, q.answer, q.reference].some((v) =>
          v.toLowerCase().includes(term),
        ),
    )
    .sort(
      ({ q: a, r: ra }, { q: b, r: rb }) =>
        Number(blocks(b)) - Number(blocks(a)) ||
        clarificationStatuses.indexOf(a.status) -
          clarificationStatuses.indexOf(b.status) ||
        rb.id - ra.id ||
        b.id - a.id,
    );
  const available = active.filter((r) => (r.clarifications?.length ?? 0) < 100);
  const target =
    available.find((r) => r.id === record?.id) ??
    (projectWide && !owner ? available[0] : undefined);
  function reset() {
    search("");
    filter("");
    filterOwner("");
    onlyBlocking(false);
    notify("");
    remove(undefined);
  }
  function edit(r: Requirement, q?: Clarification, adding = false) {
    setEditing(q ? { id: r.id, draft: q, adding } : undefined);
    writing(!!q);
    select(r.id);
    remove(undefined);
    notify("");
  }
  async function commit(
    r: Requirement,
    next: Clarification[],
    message: string,
  ) {
    if (locked || busy || r.archived) return;
    if (await save(r.id, next)) {
      edit(r);
      if (!projectWide) reset();
      notify(message);
    }
  }
  function submit(r: Requirement, q: Clarification) {
    const list = r.clarifications ?? [];
    const next = editing?.adding
      ? [...list, q]
      : list.map((row) => (row.id === q.id ? q : row));
    void commit(
      r,
      next,
      (projectWide ? code(r.id) + " / " : "") + number(q) + " saved",
    );
  }
  return (
    <section className="questions">
      <div className="reqHeader">
        <h1>
          {projectWide ? "Open Questions" : "Clarifications"}{" "}
          <small>{projectWide ? unresolved.length : rows.length}</small>
        </h1>
        {record && !locked && !editing && (
          <button
            disabled={busy || !target}
            title={
              !target ? "Maximum 100 questions per requirement" : undefined
            }
            className="primary"
            onClick={() =>
              target && edit(target, blank(target.clarifications ?? []), true)
            }
          >
            <Plus />
            Add question
          </button>
        )}
      </div>
      <div className="contextLine">
        {temporary
          ? "Temporary workspace · Changes are lost on reload."
          : locked
            ? "Read only"
            : project || "Local project"}
        {editing && " · Unsaved changes"}
      </div>
      {!record ? (
        <div className="reqEmpty">
          <h2>No active requirements</h2>
          <p>
            Create or restore a requirement in Details to record a question.
          </p>
          <button onClick={showDetails}>Open Details</button>
        </div>
      ) : (
        <>
          {editing && (
            <SideEditor
              title={editing.adding ? "Add question" : "Edit question"}
              busy={busy}
              close={() => edit(record)}
              error={error}
            >
              {projectWide && editing.adding ? (
                <Picker
                  label="Requirement"
                  searchable
                  options={available.map((r) => String(r.id))}
                  value={String(record.id)}
                  display={(v) => labels.get(v) ?? ""}
                  disabled={busy}
                  onChange={(v) => {
                    const r = available.find((item) => item.id === +v);
                    if (!r) return;
                    edit(
                      r,
                      {
                        ...editing.draft,
                        id: blank(r.clarifications ?? []).id,
                      },
                      true,
                    );
                    if (owner) filterOwner(v);
                  }}
                />
              ) : (
                <p>
                  {code(record.id)} · {record.title}
                </p>
              )}
              <QuestionForm
                draft={editing.draft}
                busy={busy}
                change={(q) => setEditing({ ...editing, draft: q })}
                save={(q) => submit(record, q)}
                cancel={() => edit(record)}
              />
            </SideEditor>
          )}
          <div className="questionLine questionContext">
            {projectWide ? (
              <Picker
                label="Filter by requirement"
                disabled={busy || !!editing}
                searchable
                clear
                placeholder="All requirements"
                options={[...labels.keys()]}
                value={owner}
                display={(v) => labels.get(v) ?? ""}
                onChange={(v) => {
                  filterOwner(v);
                  remove(undefined);
                  notify("");
                }}
              />
            ) : (
              <Picker
                label="Requirement"
                searchable
                options={[...labels.keys()]}
                value={String(record.id)}
                disabled={busy || !!editing}
                display={(v) => labels.get(v) ?? ""}
                onChange={(v) => {
                  select(+v);
                  reset();
                }}
              />
            )}
            <span>{unresolved.length} unresolved</span>
            <span data-alert={!!blockers.length}>
              {blockers.length} blocking
            </span>
            <span>{rows.length - unresolved.length} resolved</span>
          </div>
          {error && <div role="alert">{error}</div>}
          {projectWide && !editing && legacy.length > 0 && (
            <details className="legacyQuestions">
              <summary>
                Original questions · {legacy.length} requirements · excluded
                from totals
              </summary>
              {legacy.map((r) => (
                <p key={r.id}>
                  <strong>{labels.get(String(r.id))}</strong>
                  {"\n"}
                  {r.questions}
                </p>
              ))}
            </details>
          )}
          <div
            className={
              projectWide ? "questionLayout projectQuestions" : "questionLayout"
            }
          >
            <div>
              <div inert={!!editing}>
                {!!rows.length && (
                  <div className="questionLine questionFilters">
                    <label className="reqSearch">
                      <Search />
                      <input
                        type="search"
                        aria-label="Search questions"
                        placeholder="Search questions and answers…"
                        value={query}
                        onChange={(e) => {
                          search(e.target.value);
                          remove(undefined);
                        }}
                      />
                    </label>
                    <Picker
                      label="Question status filter"
                      value={mode}
                      options={
                        projectWide
                          ? [
                              "Unresolved",
                              ...clarificationStatuses,
                              "All statuses",
                            ]
                          : ["All statuses", ...clarificationStatuses]
                      }
                      onChange={(v) => {
                        filter(v);
                        remove(undefined);
                        if (v === "Resolved") onlyBlocking(false);
                      }}
                    />
                    <label className="blockingCheck">
                      <input
                        type="checkbox"
                        checked={blocking}
                        onChange={(e) => {
                          onlyBlocking(e.target.checked);
                          remove(undefined);
                          if (status === "Resolved") filter("");
                        }}
                      />
                      Blocking only
                    </label>
                  </div>
                )}
                {projectWide && rows.length > 0 && (
                  <small>
                    {shown.length} of {rows.length} questions ·{" "}
                  </small>
                )}
                {notice && <small role="status">{notice}</small>}
                {!shown.length && (
                  <div className="questionEmpty">
                    <MessageCircleQuestion />
                    <h2>
                      {rows.length
                        ? "No matching questions"
                        : "No questions yet"}
                    </h2>
                    {rows.length ? (
                      <button
                        onClick={() => {
                          reset();
                          if (projectWide) filter("All statuses");
                        }}
                      >
                        Clear filters
                      </button>
                    ) : (
                      <p>
                        Capture unclear behavior or missing decisions. Mark a
                        question as blocking if testing depends on its answer.
                      </p>
                    )}
                  </div>
                )}
                {shown.map(({ r, q, key }) => (
                  <article key={key} className="questionRow">
                    {projectWide && <h3>{r.title}</h3>}
                    <div className="questionLine">
                      <small>{projectWide ? key : number(q)}</small>
                      <span data-state={q.status}>{q.status}</span>
                      {blocks(q) && <span data-alert="true">Blocking</span>}
                      {!locked && (
                        <div className="reqButtons">
                          {q.answer && (
                            <button
                              disabled={busy}
                              onClick={() =>
                                submit(r, {
                                  ...q,
                                  status:
                                    q.status === "Resolved"
                                      ? "Open"
                                      : "Resolved",
                                })
                              }
                            >
                              {q.status === "Resolved" ? (
                                <>
                                  <RotateCcw />
                                  Reopen
                                </>
                              ) : (
                                <>
                                  <CircleCheck />
                                  Resolve
                                </>
                              )}
                            </button>
                          )}
                          <button
                            disabled={busy}
                            aria-label={
                              "Edit " + (projectWide ? key : number(q))
                            }
                            onClick={() => edit(r, q)}
                          >
                            <Pencil />
                          </button>
                          <button
                            disabled={busy}
                            aria-label={
                              "Delete " + (projectWide ? key : number(q))
                            }
                            onClick={() => remove(key)}
                          >
                            <Trash2 />
                          </button>
                        </div>
                      )}
                    </div>
                    <h2>{q.question}</h2>
                    {q.context && <p>{q.context}</p>}
                    {q.answer && (
                      <p className="answer">
                        <strong>Answer</strong> {q.answer}
                      </p>
                    )}
                    {q.reference && (
                      <p>
                        <strong>Reference</strong> {q.reference}
                      </p>
                    )}
                    <small>
                      Created {dateLabel(q.createdAt)} · Updated{" "}
                      {dateLabel(q.updatedAt)}
                    </small>
                    {deleting === key && (
                      <div className="reqButtons">
                        Delete {projectWide ? key : number(q)}?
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
                              r,
                              (r.clarifications ?? []).filter(
                                (row) => row.id !== q.id,
                              ),
                              projectWide
                                ? key + " removed"
                                : "Question removed",
                            )
                          }
                        >
                          Confirm delete
                        </button>
                      </div>
                    )}
                  </article>
                ))}
              </div>
            </div>
            {!projectWide && (
              <section className="questionSource">
                <small>
                  {code(record.id)} · {record.status}
                </small>
                <h2>{record.title}</h2>
                {record.description && <p>{record.description}</p>}
                {record.questions && (
                  <>
                    <h3>Original questions</h3>
                    <p>{record.questions}</p>
                  </>
                )}
                <h3>Acceptance criteria</h3>
                {record.acceptance && <p>{record.acceptance}</p>}
                {record.criteria?.map((c) => (
                  <p key={c.id}>
                    {c.format === "Text"
                      ? c.text
                      : "Given " +
                        c.given +
                        "\nWhen " +
                        c.when +
                        "\nThen " +
                        c.then}
                  </p>
                ))}
                {!record.criteria?.length && !record.acceptance && (
                  <p>No criteria yet.</p>
                )}
              </section>
            )}
          </div>
        </>
      )}
    </section>
  );
}
