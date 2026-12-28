import { overdue } from "./analysisDates";
import { useId, useMemo, useState } from "react";
import { ChevronDown, Check } from "lucide-react";
import type { Assessment, CheckKey, Requirement } from "../../workspace";
import { code } from "./model";
import { Picker } from "./Picker";
import { questionsByRequirement } from "./questionLinks";
import "./testability.css";

const checks: [CheckKey, string, string][] = [
  [
    "clarity",
    "Clear scope",
    "The behavior and its preconditions are unambiguous.",
  ],
  [
    "observable",
    "Observable outcome",
    "The result can be seen in the UI, an API response or a log.",
  ],
  [
    "measurable",
    "Measurable success",
    "A specific expected value or threshold determines pass or fail.",
  ],
  ["data", "Test data", "The required accounts and sample data are available."],
  [
    "environment",
    "Environment access",
    "The target build, permissions and dependencies are accessible.",
  ],
  [
    "repeatable",
    "Repeatable setup",
    "The test can start from the same state on each run.",
  ],
];
const blank: Assessment = { checks: {}, notes: "" };
type Props = {
  items: Requirement[];
  selected?: number;
  select: (id: number) => void;
  writing: (dirty: boolean) => void;
  locked: boolean;
  temporary: boolean;
  busy: boolean;
  showDetails: () => void;
  error: string;
  save: (id: number, value: Assessment) => Promise<boolean>;
  clarify: (id: number, assessment: Assessment) => Promise<boolean>;
};
function summary(value: Assessment, hasBlockers: boolean) {
  const outcomes = Object.values(value.checks);
  const passed = outcomes.filter((x) => x === "Pass").length;
  const blocked = outcomes.filter((x) => x === "Blocked").length;
  const skipped = outcomes.filter((x) => x === "NA").length;
  const pending = checks.length - outcomes.length;
  const status =
    blocked || hasBlockers
      ? "Blocked"
      : pending === checks.length
        ? "Not reviewed"
        : pending
          ? "In review"
          : passed
            ? "Testable"
            : "Not applicable";
  return { passed, blocked, skipped, pending, status };
}
export function Testability({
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
  clarify,
}: Props) {
  const questions = useMemo(() => questionsByRequirement(items), [items]);
  const blockers = (r: Requirement) => (questions.get(r.id) ?? []).filter(
    ({ q }) => q.blocking && q.status !== "Resolved",
  );
  const hintId = useId();
  const active = items.filter((r) => !r.archived);
  const [draft, setDraft] = useState<{ id: number; value: Assessment }>();
  const [saved, setSaved] = useState<number>();
  const blockedGroups = checks.map(([key, name]) => ({
    name, rows: active.filter((r) => r.testability?.checks[key] === "Blocked"),
  }));
  blockedGroups.push({ name: "Blocking clarifications", rows: active.filter((r) => blockers(r).length > 0) });
  const blockedTotal = new Set(blockedGroups.flatMap(({ rows }) => rows.map((r) => r.id))).size;
  const record =
    active.find((r) => r.id === (draft?.id ?? selected)) ?? active[0];
  if (!record)
    return (
      <section className="testPage">
        <h1>Testability</h1>
        <div className="reqEmpty">
          <h2>No active requirements</h2>
          <p>Create or restore a requirement to review its testability.</p>
          <button onClick={showDetails}>Open Details</button>
        </div>
      </section>
    );
  const labels = new Map(
    active.map((r) => [String(r.id), code(r.id) + " · " + r.title]),
  );
  const original = record.testability ?? blank;
  const value = draft?.value ?? original;
  const blockingQuestions = blockers(record);
  const { passed, blocked, skipped, pending, status } = summary(value, blockingQuestions.length > 0);
  const oversized = new TextEncoder().encode(value.notes).length > 4096;
  const missingNotes = (blocked > 0 || skipped > 0) && !value.notes.trim();
  const disabled = locked || busy;
  function change(next: Assessment) {
    const dirty =
      next.notes !== original.notes ||
      (next.owner ?? "") !== (original.owner ?? "") ||
      (next.dueDate ?? "") !== (original.dueDate ?? "") ||
      checks.some(([key]) => next.checks[key] !== original.checks[key]);
    setDraft(dirty ? { id: record.id, value: next } : undefined);
    setSaved(undefined);
    select(record.id);
    writing(dirty);
  }
  function mark(key: CheckKey, result: Assessment["checks"][CheckKey]) {
    const next = { ...value.checks };
    if (result) next[key] = result;
    else delete next[key];
    change({ ...value, checks: next });
  }
  async function commit() {
    if (!draft || oversized || missingNotes || disabled) return;
    if (await save(record.id, { ...value, notes: value.notes.trim() })) {
      setDraft(undefined);
      writing(false);
      setSaved(record.id);
      select(record.id);
    }
  }
  const criteria = record.criteria ?? [];
  const unresolved = (record.risks ?? []).filter(
    (r) => r.status === "Open" || r.status === "Mitigating",
  );
  return (
    <section className="testPage">
      <div className="reqHeader">
        <h1>Testability</h1>
        <div className="reqButtons">
          {draft && (
            <button disabled={busy} onClick={() => change(original)}>
              Discard changes
            </button>
          )}
          {!draft && saved === record.id && (
            <small role="status">
              <Check />
              Saved
            </small>
          )}
          {!locked && (
            <button
              className="primary"
              disabled={!draft || oversized || missingNotes || busy}
              onClick={() => void commit()}
            >
              Save review
            </button>
          )}
        </div>
      </div>
      <div className="contextLine">
        {temporary
          ? "Temporary workspace · Changes are lost on reload."
          : locked
            ? "Read only"
            : "Local project"}
        {draft && " · Unsaved changes"}
      </div>
      {error && <div role="alert">{error}</div>}
      <div className="testContext">
        <Picker
          label="Requirement"
          searchable
          value={String(record.id)}
          disabled={busy || !!draft}
          options={[...labels.keys()]}
          display={(v) => labels.get(v) ?? ""}
          onChange={(v) => {
            setSaved(undefined);
            select(+v);
          }}
        />
        <small>
          {
            active.filter(
              (r) =>
                summary(
                  r.id === record.id ? value : (r.testability ?? blank),
                  blockers(r).length > 0,
                ).status === "Testable",
            ).length
          }{" "}
          of {active.length} testable
        </small>
      </div>
      <details className="testBlock projectBlockers">
        <summary>Project blockers · {blockedTotal} requirements</summary>
        {blockedTotal === 0 && <p>No blocked requirements.</p>}
        {blockedGroups.filter(({ rows }) => rows.length > 0).map(({ name, rows }) => (
          <section key={name}>
            <h3>{name} · {rows.length}</h3>
            <ul>
              {rows.map((r) => <li key={r.id}>
                <button disabled={busy || !!draft} onClick={() => { select(r.id); setSaved(undefined); }}>
                  {code(r.id)} · {r.title}
                </button>
                {r.testability?.owner && <small>Owner · {r.testability.owner}</small>}
                {r.testability?.dueDate && <small data-alert={overdue(r.testability.dueDate)}>
                  {overdue(r.testability.dueDate) ? "Overdue" : "Due"} · {r.testability.dueDate}
                </small>}
              </li>)}
            </ul>
          </section>
        ))}
      </details>
      <div className="testLayout" key={record.id}>
        <div>
          <h2>Review checklist</h2>
          <p>
            Check each condition you can confirm. Use Blocked or N/A for
            exceptions.
          </p>
          {checks.map(([key, name, hint]) => {
            const state = value.checks[key];
            return (
              <div className="testRow" key={key} data-result={state}>
                <label>
                  <input
                    type="checkbox"
                    aria-label={name}
                    aria-describedby={hintId + "-" + key}
                    checked={state === "Pass"}
                    disabled={disabled}
                    onChange={(e) =>
                      mark(key, e.target.checked ? "Pass" : undefined)
                    }
                  />
                  <div>
                    {name}
                    <small id={hintId + "-" + key}>{hint}</small>
                  </div>
                </label>
                <Picker
                  label={name + " result"}
                  value={state ?? "Pending"}
                  disabled={disabled}
                  options={["Pending", "Pass", "Blocked", "NA"]}
                  display={(v) => (v === "NA" ? "N/A" : v)}
                  onChange={(v) =>
                    mark(
                      key,
                      v === "Pending"
                        ? undefined
                        : (v as Assessment["checks"][CheckKey]),
                    )
                  }
                />
              </div>
            );
          })}
        </div>
        <div className="reviewSummary">
          <div className="testLine">
            <h2>Assessment</h2>
            <b role="status" data-result={status}>
              {status}
            </b>
          </div>
          <div className="reviewTrack" aria-hidden="true">
            {checks.map(([key]) => (
              <i key={key} data-result={value.checks[key]} />
            ))}
          </div>
          <div className="reviewCounts">
            {Object.entries({
              Passed: passed,
              Blocked: blocked,
              Pending: pending,
              "N/A": skipped,
            }).map(([label, n]) => (
              <div key={label}>
                {label}
                <b>{n}</b>
              </div>
            ))}
          </div>
          {blockingQuestions.length > 0 && (
            <div className="testBlock" data-result="Blocked">
              <b>Blocking clarifications · {blockingQuestions.length}</b>
              {blockingQuestions.map(({ q, key }) => (
                <p key={key}>{q.question}</p>
              ))}
            </div>
          )}
          <label>
            Review notes
            <textarea
              rows={4}
              disabled={disabled}
              placeholder="Record blockers, evidence or reasons for N/A."
              value={value.notes}
              onChange={(e) => change({ ...value, notes: e.target.value })}
            />
          </label>
          {missingNotes && <small role="alert">Explain Blocked and N/A checks in Review notes.</small>}
          {oversized && <small role="alert">Notes exceed 4,096 bytes.</small>}
          <div className="analysisAssignment">
            <label>
              Blocker owner
              <input disabled={disabled} maxLength={256} value={value.owner ?? ""}
                onChange={(e) => change({ ...value, owner: e.target.value })} />
            </label>
            <label>
              Blocker due date
              <input disabled={disabled} type="date" value={value.dueDate ?? ""}
                onChange={(e) => change({ ...value, dueDate: e.target.value })} />
            </label>
          </div>
          {blocked > 0 && !locked && (
            <div className="reqButtons">
              <button type="button" disabled={disabled || !!draft || missingNotes}
                onClick={() => void clarify(record.id, original)}>Create clarification</button>
              {!!draft && <small>Save this review before creating a clarification.</small>}
            </div>
          )}
          <h2>Requirement context</h2>
          <details>
            <summary>
              <ChevronDown />
              Description
            </summary>
            <p>{record.description || "No description yet."}</p>
          </details>
          <details>
            <summary>
              <ChevronDown />
              Acceptance criteria{" "}
              <small>
                {criteria.length + (record.acceptance?.trim() ? 1 : 0)}
              </small>
            </summary>
            {record.acceptance && <p>{record.acceptance}</p>}
            {criteria.map((c) => (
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
            {!record.acceptance && !criteria.length && <p>No criteria yet.</p>}
          </details>
          <details>
            <summary>
              <ChevronDown />
              Unresolved risks <small>{unresolved.length}</small>
            </summary>
            {unresolved.map((r) => (
              <p key={r.id}>
                {r.title} · {r.status}
              </p>
            ))}
            {!unresolved.length && <p>No unresolved risks.</p>}
          </details>
        </div>
      </div>
    </section>
  );
}
