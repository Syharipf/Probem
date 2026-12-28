import { decisionCsv, questionGroups, questionRecap } from "./questionLinks";
import { ageDays, overdue } from "./analysisDates";
import { SideEditor } from "../SideEditor";
import { Fragment, useEffect, useState } from "react";
import {
  ChevronRight,
  CircleAlert,
  CircleCheck,
  Clock3,
  Download,
  MessageCircleQuestion,
  MessageSquare,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  Trash2,
  UsersRound,
  X,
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
  exportDecisions?: (name: string, content: string) => Promise<void>;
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
  reply: (id: number, questionId: number, text: string) => Promise<boolean>;
  promote: (id: number, questionId: number) => Promise<boolean>;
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
  links,
  draft,
  change,
  save,
  cancel,
  busy,
}: {
  links: Map<string, string>;
  draft: Clarification;
  change: (q: Clarification) => void;
  save: (q: Clarification) => void;
  cancel: () => void;
  busy: boolean;
}) {
  const ids = draft.requirementIds ?? [];
  const missing = draft.status !== "Open" && !draft.answer.trim();
  const missingDecisionMaker = draft.status === "Resolved" && !draft.decidedBy?.trim();
  const tooLong = [
    draft.question,
    draft.context,
    draft.answer,
    draft.reference,
  ].some((text) => new TextEncoder().encode(text).length > 4096);
  const invalidName = [draft.assignee, draft.decidedBy].some((name) =>
    name && (new TextEncoder().encode(name.trim()).length > 256 || /[\u0000-\u001f\u007f-\u009f]/.test(name))
  );
  const valid = draft.question.trim() && !missing && !missingDecisionMaker && !tooLong && !invalidName;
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
            decidedBy: draft.decidedBy?.trim(),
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
        <div className="analysisAssignment">
          <label>
            Answer owner
            <input maxLength={256} value={draft.assignee ?? ""}
              placeholder="PM, developer or name"
              onChange={(e) => change({ ...draft, assignee: e.target.value })} />
          </label>
          <label>
            Answer due date
            <input type="date" value={draft.dueDate ?? ""}
              onChange={(e) => change({ ...draft, dueDate: e.target.value })} />
          </label>
        </div>
        <label>
          Decision maker
          <input required={draft.status === "Resolved"} maxLength={256} value={draft.decidedBy ?? ""}
            placeholder="Who made this decision?"
            onChange={(e) => change({ ...draft, decidedBy: e.target.value })} />
        </label>
        <div className="questionLinks">
          <Picker label="Link additional requirement" placeholder="Link additional requirement"
            searchable value="" disabled={busy || ids.length >= 100}
            options={[...links.keys()].filter((v) => !ids.includes(+v))}
            display={(v) => links.get(v) ?? code(+v)}
            onChange={(v) => change({ ...draft, requirementIds: [...ids, +v] })} />
          {ids.map((id) => <button type="button" key={id}
            aria-label={"Unlink " + code(id)}
            onClick={() => change({ ...draft, requirementIds: ids.filter((v) => v !== id) })}>
            {links.get(String(id)) ?? code(id)} ×
          </button>)}
        </div>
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
        {invalidName && <small role="alert">Use names up to 256 bytes without control characters.</small>}
        {missingDecisionMaker && <small role="alert">Record who made the final decision.</small>}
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
function QuestionDiscussion({ requirement, question, locked, busy, draft, setDraft, reply, promote }: {
  requirement: Requirement;
  question: Clarification;
  locked: boolean;
  busy: boolean;
  draft: string;
  setDraft: (text: string) => void;
  reply: (text: string) => Promise<boolean>;
  promote: () => Promise<boolean>;
}) {
  const [copyResult, setCopyResult] = useState("");
  const message = [
    code(requirement.id) + " · " + requirement.title + " · " + number(question),
    question.assignee && "For " + question.assignee,
    question.question,
    question.context && "Context · " + question.context,
    question.reference && "Reference · " + question.reference,
    question.dueDate && "Due · " + question.dueDate,
  ].filter(Boolean).join("\n\n");
  const age = ageDays(question.createdAt);
  const late = question.status !== "Resolved" && overdue(question.dueDate);
  const aging = question.blocking && question.status !== "Resolved" && (age ?? 0) >= 7;
  const tooLong = new TextEncoder().encode(draft).length > 4096;
  return <>
    <div className="analysisSignals">
      {question.assignee && <small>Answer owner · {question.assignee}</small>}
      {question.dueDate && <small data-alert={late}>{late ? "Overdue" : "Due"} · <time dateTime={question.dueDate}>{question.dueDate}</time></small>}
      {age !== undefined && question.status !== "Resolved" && <small data-alert={aging}>
        Open for {age} {age === 1 ? "day" : "days"}{aging ? " · Aging blocker" : ""}
      </small>}
    </div>
    <div className="reqButtons questionTools">
      <button type="button" onClick={async () => {
        try { await navigator.clipboard.writeText(message); setCopyResult("Message copied."); }
        catch { setCopyResult("Select and copy the message below."); }
      }}>Copy message</button>
      {!locked && question.status === "Resolved" && !question.criterionId &&
        <button type="button" disabled={busy} onClick={() => void promote()}>Create acceptance criterion</button>}
      {question.criterionId && <small>Created AC-{String(question.criterionId).padStart(3, "0")}</small>}
      {copyResult && <small role="status">{copyResult}</small>}
    </div>
    {copyResult.startsWith("Select") && <textarea readOnly aria-label="Message to copy" value={message} onFocus={(e) => e.target.select()} />}
    <details className="questionDiscussion">
      <summary>Discussion · {question.replies?.length ?? 0}</summary>
      <ol>
        {question.replies?.map((entry, index) => (
          <li key={index}><small>{entry.actor} · {dateLabel(entry.at)}</small><p>{entry.text}</p></li>
        ))}
      </ol>
      {!locked && (question.replies?.length ?? 0) < 200 && <form onSubmit={async (event) => {
        event.preventDefault();
        if (busy || tooLong || !draft.trim()) return;
        if (await reply(draft)) setDraft("");
      }}>
        <label>Reply to {number(question)}
          <textarea rows={2} disabled={busy} value={draft} onChange={(e) => setDraft(e.target.value)} />
        </label>
        {tooLong && <small role="alert">Maximum 4,096 bytes per reply.</small>}
        <button type="submit" disabled={busy || tooLong || !draft.trim()}>Post reply</button>
      </form>}
    </details>
  </>;
}

export function Clarifications({
  projectWide = false,
  exportDecisions,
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
  reply,
  promote,
}: Props) {
  const active = items.filter((r) => !r.archived);
  const [editing, setEditing] = useState<{
    id: number;
    draft: Clarification;
    adding: boolean;
  }>();
  const [replyDrafts, setReplies] = useState<Record<string, string>>({});
  const unsent = Object.values(replyDrafts).filter((text) => text.trim()).length;
  useEffect(() => {
    writing(!!editing || unsent > 0);
  }, [writing, editing, unsent]);
  const [grouped, group] = useState(false);
  const [fallback, setFallback] = useState("");
  const [exporting, setExporting] = useState(false);
  const [lateOnly, filterLate] = useState(false);
  const [query, search] = useState("");
  const [status, filter] = useState("");
  const [owner, filterOwner] = useState("");
  const [answerOwner, filterAnswerOwner] = useState("");
  const [expanded, expand] = useState<string>();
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
  const rows = active.flatMap((r) =>
    (r.clarifications ?? []).filter((q) => projectWide || r.id === record?.id || (record && q.requirementIds?.includes(record.id))).map((q) => ({
      r,
      q,
      key: code(r.id) + " / " + number(q),
    })),
  );
  const unresolved = rows.filter(({ q }) => q.status !== "Resolved");
  const blocks = (q: Clarification) => q.blocking && q.status !== "Resolved";
  const blockers = unresolved.filter(({ q }) => q.blocking);
  const overdueBlockers = blockers.filter(({ q }) => overdue(q.dueDate));
  const owners = new Map(questionGroups(rows).map(({ name }) => ["owner:" + name.toLowerCase(), name || "Unassigned"]));
  const legacy = projectWide ? active.filter((r) => r.questions?.trim()) : [];
  const term = query.trim().toLowerCase();
  const mode = status || (projectWide ? "Unresolved" : "All statuses");
  const shown = rows
    .filter(
      ({ r, q, key }) =>
        (!projectWide || !owner || r.id === +owner || q.requirementIds?.includes(+owner)) &&
        (!projectWide || !answerOwner || answerOwner === "owner:" + (q.assignee ?? "").trim().toLowerCase()) &&
        (!blocking || blocks(q)) &&
        (!lateOnly || (blocks(q) && overdue(q.dueDate))) &&
        (mode === "All statuses" ||
          (mode === "Unresolved"
            ? q.status !== "Resolved"
            : q.status === mode)) &&
        [key, r.title, q.question, q.context, q.answer, q.reference, q.assignee ?? "", q.decidedBy ?? "", ...(q.requirementIds ?? []).map((id) => labels.get(String(id)) ?? code(id))].some((v) =>
          v.toLowerCase().includes(term),
        ),
    )
    .sort(
      ({ q: a, r: ra }, { q: b, r: rb }) =>
        Number(blocks(b) && overdue(b.dueDate)) - Number(blocks(a) && overdue(a.dueDate)) ||
        Number(blocks(b)) - Number(blocks(a)) ||
        clarificationStatuses.indexOf(a.status) -
          clarificationStatuses.indexOf(b.status) ||
        rb.id - ra.id ||
        b.id - a.id,
    );
  const groups = projectWide && grouped ? questionGroups(shown) : [{ name: "", blockers: 0, rows: shown }];
  const decisions = rows.filter(({ r, q }) => q.status === "Resolved" &&
    (!owner || r.id === +owner || q.requirementIds?.includes(+owner)) &&
    (!projectWide || !answerOwner || answerOwner === "owner:" + (q.assignee ?? "").trim().toLowerCase()));
  const summary = [
    { label: "Unresolved", count: unresolved.length, icon: MessageCircleQuestion, selected: mode === "Unresolved" && !blocking && !lateOnly, status: "Unresolved" },
    { label: "Blocking", count: blockers.length, icon: CircleAlert, selected: blocking && !lateOnly, status: "Unresolved" },
    { label: "Overdue blockers", count: overdueBlockers.length, icon: Clock3, selected: lateOnly, status: "Unresolved" },
    { label: "Resolved", count: rows.length - unresolved.length, icon: CircleCheck, selected: mode === "Resolved", status: "Resolved" },
  ];
  function selectSummary(index: number) {
    const metric = summary[index];
    filter(metric.selected ? "All statuses" : metric.status);
    onlyBlocking(!metric.selected && index === 1);
    filterLate(!metric.selected && index === 2);
    remove(undefined);
  }
  async function exportCsv() {
    if (!exportDecisions || exporting) return;
    setExporting(true);
    try {
      await exportDecisions("resolved-decisions.csv", decisionCsv(decisions));
    } catch (error) {
      notify("Export failed · " + String(error));
    } finally {
      setExporting(false);
    }
  }
  const available = active.filter((r) => (r.clarifications?.length ?? 0) < 100);
  const target =
    available.find((r) => r.id === record?.id) ??
    (projectWide && !owner ? available[0] : undefined);
  function reset() {
    filterLate(false);
    search("");
    filter("");
    filterOwner("");
    filterAnswerOwner("");
    onlyBlocking(false);
    notify("");
    remove(undefined);
  }
  function edit(r: Requirement, q?: Clarification, adding = false) {
    setEditing(q ? { id: r.id, draft: q, adding } : undefined);
    if (q && !adding) expand(code(r.id) + " / " + number(q));
    if (q && (projectWide || adding)) select(r.id);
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
    expand(code(r.id) + " / " + number(q));
    void commit(
      r,
      next,
      (projectWide ? code(r.id) + " / " : "") + number(q) + " saved",
    );
  }
  return (
    <section className={projectWide ? "questions questionsHub" : "questions"}>
      <div className="reqHeader">
        <h1>
          {projectWide ? "Open Questions" : "Clarifications"}{" "}
          {!projectWide && <small>{rows.length}</small>}
        </h1>
        <div className="questionHeaderActions">
        {projectWide && record && exportDecisions && (
          <button className="questionSecondaryAction" disabled={!!editing || exporting || busy || !decisions.length}
            title="Export resolved decisions for the selected requirements and owners"
            onClick={() => void exportCsv()}>
            <Download /> Export decisions
          </button>
        )}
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
                        requirementIds: editing.draft.requirementIds?.filter((id) => id !== r.id),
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
                links={new Map([...labels].filter(([id]) => +id !== record.id))}
                draft={editing.draft}
                busy={busy}
                change={(q) => setEditing({ ...editing, draft: q })}
                save={(q) => submit(record, q)}
                cancel={() => edit(record)}
              />
            </SideEditor>
          )}
          {projectWide ? (
            <div className="questionMetrics" aria-label="Question overview">
              {summary.map(({label, count, icon: Icon, selected}, index) => (
                <button key={label} type="button" disabled={busy || !!editing}
                  data-kind={index} aria-pressed={selected} onClick={() => selectSummary(index)}>
                  <span className="questionMetricLabel"><Icon /> {label}</span>
                  <b>{count}</b>
                </button>
              ))}
            </div>
          ) : (
          <div className="questionLine questionContext">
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
            <span>{unresolved.length} unresolved</span>
            <span data-alert={!!blockers.length}>
              {blockers.length} blocking
            </span>
            <span>{rows.length - unresolved.length} resolved</span>
            <button className="filterToggle" disabled={busy || !!editing} aria-pressed={lateOnly}
              onClick={() => filterLate(!lateOnly)}>
              Overdue blockers · {blockers.filter(({ q }) => overdue(q.dueDate)).length}
            </button>
          </div>
          )}
          {fallback && <label>Copy recap manually
            <textarea readOnly rows={5} value={fallback} onFocus={(e) => e.target.select()} />
            <button type="button" onClick={() => setFallback("")}>Close recap</button>
          </label>}
          {unsent > 0 && <div className="reqButtons">
            <small role="status">{unsent} unsent {unsent === 1 ? "reply" : "replies"}</small>
            <button disabled={busy} onClick={() => setReplies({})}>Discard unsent replies</button>
          </div>}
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
                        if (v !== "Unresolved") {
                          onlyBlocking(false);
                          filterLate(false);
                        }
                      }}
                    />
                    {projectWide ? <>
                      <Picker label="Filter by requirement" searchable clear
                        placeholder="All requirements" options={[...labels.keys()]}
                        value={owner} display={(v) => labels.get(v) ?? ""}
                        onChange={(v) => { filterOwner(v); remove(undefined); }} />
                      <Picker label="Filter by answer owner" searchable clear
                        placeholder="All owners" options={[...owners.keys()]}
                        value={answerOwner} display={(v) => owners.get(v) ?? ""}
                        onChange={(v) => { filterAnswerOwner(v); remove(undefined); }} />
                    </> : <label className="blockingCheck">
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
                    </label>}
                  </div>
                )}
                {projectWide && rows.length > 0 && (
                  <div className="questionListToolbar">
                    <small>{shown.length} of {rows.length} questions</small>
                    <div>
                      {(query || owner || answerOwner || blocking || lateOnly || mode !== "Unresolved") && (
                        <button type="button" onClick={reset}><X /> Clear filters</button>
                      )}
                      <button type="button" aria-pressed={grouped} onClick={() => group(!grouped)}>
                        <UsersRound /> Group by answer owner
                      </button>
                    </div>
                  </div>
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
                <div className={projectWide && shown.length ? "scrollRegion questionRows" : undefined}
                  role={projectWide && shown.length ? "region" : undefined}
                  aria-label={projectWide && shown.length ? "Open question results" : undefined}
                  tabIndex={projectWide && shown.length ? 0 : undefined}>
                {projectWide && !!shown.length && <div className="questionListHead questionGrid scrollHeader" aria-hidden="true">
                  <span>Question</span><span>Answer owner</span><span>Status</span><span>Due date</span><span />
                </div>}
                {groups.map((bucket) => (
                  <Fragment key={bucket.name}>
                    {projectWide && grouped && !!bucket.rows.length && (
                      <div className="questionLine questionGroup">
                        <h3>{bucket.name || "Unassigned"}</h3>
                        <span data-alert={bucket.blockers > 0}>{bucket.blockers} blocking</span>
                        <span>{bucket.rows.length} shown</span>
                        <button type="button" aria-label={"Copy recap for " + (bucket.name || "Unassigned")}
                          onClick={async () => {
                            const text = questionRecap(bucket.name, bucket.rows);
                            setFallback("");
                            try {
                              await navigator.clipboard.writeText(text);
                              notify("Recap copied · " + bucket.rows.length + " questions");
                            } catch {
                              setFallback(text);
                              notify("Select and copy the recap manually.");
                            }
                          }}>Copy recap</button>
                      </div>
                    )}
                    {bucket.rows.map(({ r, q, key }) => (
                  <article key={key} className="questionRow" data-expanded={projectWide && expanded === key}>
                    {projectWide && (
                      <button type="button" className="questionSummary questionGrid"
                        aria-expanded={expanded === key}
                        aria-controls={"question-" + r.id + "-" + q.id}
                        onClick={() => { expand(expanded === key ? undefined : key); remove(undefined); }}>
                        <div className="questionIdentity">
                          <b>{q.question}</b>
                          <small title={key + " · " + r.title}>{key} · {r.title}</small>
                          <div className="questionMeta">
                            {!!q.requirementIds?.length && <small>+{q.requirementIds.length} linked</small>}
                            {!!q.replies?.length && <small><MessageSquare /> {q.replies.length} {q.replies.length === 1 ? "reply" : "replies"}</small>}
                            {!!replyDrafts[key]?.trim() && <small data-alert="true">Unsent reply</small>}
                          </div>
                        </div>
                        <span className="questionOwner" title={q.assignee || "Unassigned"}>{q.assignee || "Unassigned"}</span>
                        <div className="questionStatusStack">
                          <span className="questionBadge" data-state={q.status}>{q.status}</span>
                          {blocks(q) && <span className="questionBadge" data-alert="true"><CircleAlert /> Blocking</span>}
                        </div>
                        <div className="questionDue" data-alert={q.status !== "Resolved" && overdue(q.dueDate)}>
                          {q.dueDate ? <time dateTime={q.dueDate}>{q.dueDate}</time> : <small>No due date</small>}
                          {q.status !== "Resolved" && overdue(q.dueDate) && <small>Overdue</small>}
                        </div>
                        <ChevronRight className="questionChevron" />
                      </button>
                    )}
                    <div className="questionDetails uiSurfaceReveal" id={projectWide ? "question-" + r.id + "-" + q.id : undefined}
                      hidden={projectWide && expanded !== key}>
                    {(projectWide || r.id !== record.id) && <h3>{r.title}</h3>}
                    {!!q.requirementIds?.length && <p><strong>Also affects</strong>{" "}
                      {q.requirementIds.map((id) => labels.get(String(id)) ?? code(id)).join(", ")}</p>}
                    {q.status === "Resolved" && <p>
                      <strong>Resolved</strong> {dateLabel(q.resolvedAt)} · {q.decidedBy || "Decision maker not recorded"}
                    </p>}
                    <div className="questionLine">
                      <small>{projectWide || q.requirementIds?.length ? key : number(q)}</small>
                      <span data-state={q.status}>{q.status}</span>
                      {blocks(q) && <span data-alert="true">Blocking</span>}
                      {!locked && (
                        <div className="reqButtons">
                          {q.answer && (
                            <button
                              disabled={busy}
                              onClick={() => {
                                const next: Clarification = {
                                  ...q,
                                  status:
                                    q.status === "Resolved"
                                      ? "Open"
                                      : "Resolved",
                                };
                                if (next.status === "Resolved" && !next.decidedBy?.trim()) edit(r, next);
                                else submit(r, next);
                              }}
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
                              "Edit " + (projectWide || q.requirementIds?.length ? key : number(q))
                            }
                            onClick={() => edit(r, q)}
                          >
                            <Pencil />
                          </button>
                          <button
                            disabled={busy || !!replyDrafts[key]?.trim()}
                            aria-label={
                              "Delete " + (projectWide || q.requirementIds?.length ? key : number(q))
                            }
                            onClick={() => remove(key)}
                            title={replyDrafts[key]?.trim() ? "Discard or post the reply before deleting" : undefined}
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
                    <QuestionDiscussion requirement={r} question={q} locked={locked} busy={busy}
                      draft={replyDrafts[key] ?? ""}
                      setDraft={(text) => setReplies((drafts) => ({ ...drafts, [key]: text }))}
                      reply={(text) => reply(r.id, q.id, text)}
                      promote={() => promote(r.id, q.id)} />
                    {deleting === key && (
                      <div className="reqButtons">
                        Delete {projectWide || q.requirementIds?.length ? key : number(q)}?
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
                    </div>
                  </article>
                    ))}
                  </Fragment>
                ))}
                </div>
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
