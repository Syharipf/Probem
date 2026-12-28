import { ListPlus, Search } from "lucide-react";
import { isPerformance } from "./caseTypes";
import { time, type Case, type Attempt } from "../workspace";
import { actions, type Props } from "./actions";
import { Table } from "./Table";
export function latestByCase({ w }: Props) {
  return new Map(w.state.attempts.map((t) => [t.case, t]));
}
export function CaseSelect({
  options,
  empty,
}: {
  options: Case[];
  empty: string;
}) {
  if (!options.length) return <p>{empty}</p>;
  return (
    <label>
      Case
      <select name="case" required>
        {options.map((c) => (
          <option key={c.id} value={c.id}>
            C{c.id} · {c.title} · {c.expected}
          </option>
        ))}
      </select>
    </label>
  );
}
// The stored schema identifies engine mappings by gate and reporter path.
export function caseMenu(c: Case) {
  if (isPerformance(c)) return "JMeter";
  return c.key.split("/").length >= 3 ? "Playwright" : "Manual testing";
}
export function TestingGuide({
  w,
  lead,
  go,
  empty,
}: Props & { empty: boolean }) {
  const { approved, ready } = w.state;
  if (!empty && ready && !lead) return null;
  return (
    <footer>
      {empty && (
        <>
          <span>
            {approved
              ? "Start a revision to add cases."
              : "Add a case for this method."}
          </span>
          <button onClick={() => go(approved ? "Plan & risks" : "Test cases")}>
            {approved ? "Plan & risks" : "Test cases"}
          </button>
        </>
      )}
      {!ready && (
        <>
          <span>QA lead approval and readiness checks required.</span>
          <button onClick={() => go("Readiness")}>Review readiness</button>
        </>
      )}
      {lead && <span>Sign in as tester to run tests.</span>}
    </footer>
  );
}
export function Trace(props: Props & { cases?: Case[] }) {
  const s = props.w.state;
  const latest = latestByCase(props);
  const titles = new Map(s.requirements.map((r) => [r.id, r.title]));
  return (
    <Table
      title="Traceability matrix"
      columns={[
        "Requirement",
        "Case",
        "Oracle",
        "Mapping key",
        "Gate",
        "Latest result",
      ]}
      rows={(props.cases ?? s.cases).map((c) => [
        "R" + c.req + " · " + titles.get(c.req),
        "C" + c.id + " · " + c.title,
        c.expected,
        c.key,
        c.gate,
        c.needsRetest ? "Needs retest" : latest.get(c.id)?.status ?? "missing",
      ])}
    />
  );
}
export function Attempts(props: Props & { attempts?: Attempt[] }) {
  const attempts = props.attempts ?? props.w.state.attempts;
  const retries = attempts.filter((t) => t.retryOf).length;
  return (
    <Table
      title={
        "Run history · " + retries + (retries === 1 ? " retry" : " retries")
      }
      columns={["Attempt", "Case", "Status", "Source", "Evidence", "Timestamp"]}
      rows={attempts
        .slice()
        .reverse()
        .map((t) => [
          "A" + t.id + (t.retryOf ? " after A" + t.retryOf : ""),
          "C" + t.case,
          t.status,
          t.source,
          <>
            {t.evidence}
            {!!t.samples.length && (
              <details>
                <summary>{t.samples.length} samples</summary>
                {t.samples.join(", ")} ms
              </details>
            )}
          </>,
          time(t.at),
        ])}
    />
  );
}
export function Defects(props: Props) {
  const s = props.w.state;
  const { lead } = props;
  const { button } = actions(props);
  return (
    <Table
      title="Defect register"
      columns={["Defect", "Case", "Attempt", "Status", "Next action"]}
      rows={s.defects.map((d) => [
        "D" + d.id + " · " + d.title,
        "C" + d.case,
        "R" + (d.revision ?? s.revision) + " / A" + d.attempt,
        d.status,
        d.status === "closed"
          ? "Passed A" + d.retest
          : d.status === "ready-for-retest"
            ? "Run the case again"
            : button(
                (
                  {
                    open: "Triage",
                    reopened: "Triage",
                    triaged: "Start fix",
                    fixing: "Queue retest",
                  } as Record<string, string>
                )[d.status],
                "transition",
                { id: d.id },
                lead || !s.ready,
              ),
      ])}
    />
  );
}

type RecordEmptyProps = {
  noun: string;
  onClear?: () => void;
  onAdd?: () => void;
  disabled?: boolean;
};

export function RecordEmpty({
  noun,
  onClear,
  onAdd,
  disabled = false,
}: RecordEmptyProps) {
  const searching = Boolean(onClear);

  return (
    <div className="recordEmptyState">
      <span className="recordEmptyIcon" aria-hidden="true">
        {searching ? <Search /> : <ListPlus />}
      </span>
      <div>
        <strong>{searching ? "No matching entries" : "No entries yet"}</strong>
        {(searching || onAdd) && <p>
          {searching
            ? "Try a different search term or clear the search."
            : "Get started by adding your first entry."}
        </p>}
      </div>
      {searching ? (
        <button type="button" onClick={onClear}>
          Clear search
        </button>
      ) : onAdd ? (
        <button type="button" className="primary" onClick={onAdd} disabled={disabled}>
          Add {noun}
        </button>
      ) : null}
    </div>
  );
}
