import { useState } from "react";
import { ArrowRight, ChevronRight } from "lucide-react";
import type { Workspace } from "../workspace";
import {
  executionTrend,
  byTestType,
  type planningProgress,
  activityTarget,
} from "./overviewModel";
import { lifecycle } from "./overviewLifecycle";

type Props = { workspace: Workspace; go: (page: string) => void };
const dateLabel = new Intl.DateTimeFormat("en", {
  month: "short",
  day: "numeric",
});
const timestamp = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
});
const hours = new Intl.NumberFormat("en", { maximumFractionDigits: 3 });

export function Lifecycle({ workspace, go }: Props) {
  return (
    <>
      <h2>Test lifecycle</h2>
      {lifecycle(workspace).map(({ stage, summary, items }) => (
        <details className="ovStage" key={stage}>
          <summary>
            <strong>{stage}</strong>
            <span>{summary}</span>
            <ChevronRight />
          </summary>
          {items.map((item) => (
            <button
              key={item.page}
              className="ovLine"
              onClick={() => go(item.page)}
            >
              {item.page}
              <span>{item.summary}</span>
              <ArrowRight />
            </button>
          ))}
        </details>
      ))}
    </>
  );
}

export function Trend({ workspace, go }: Props) {
  const [days, range] = useState(7);
  const { points, undated } = executionTrend(workspace.state, days);
  const peak = Math.max(1, ...points.flatMap((p) => [p.attempts, p.defects]));
  const sum = (metric: "attempts" | "defects") =>
    points.reduce((n, p) => n + p[metric], 0);
  return (
    <section className="ovTrend ovCard">
      <div className="reqHeader">
        <h2>Execution & defects</h2>
        <div className="reqButtons">
          {[7, 30].map((n) => (
            <button key={n} aria-pressed={n === days} onClick={() => range(n)}>
              {n} days
            </button>
          ))}
        </div>
      </div>
      <div className="ovLegend">
        <button onClick={() => go("Evidence")}>
          <i data-kind="attempts" />
          Attempts <b>{sum("attempts")}</b>
        </button>
        <button onClick={() => go("Defects")}>
          <i data-kind="fail" />
          New defects <b>{sum("defects")}</b>
        </button>
      </div>
      <div className="ovPlot" key={days}>
        {points.map((p, i) => {
          const date = dateLabel.format(p.date);
          const tip =
            date +
            " · " +
            p.attempts +
            " attempts · " +
            p.defects +
            " new defects";
          return (
            <div className="ovDay" key={date}>
              {(["attempts", "defects"] as const).map((key) => (
                <button
                  key={key}
                  title={tip}
                  tabIndex={p[key] ? 0 : -1}
                  aria-label={date + " · " + p[key] + " " + key}
                  onClick={() =>
                    go(key === "attempts" ? "Evidence" : "Defects")
                  }
                >
                  <i
                    data-kind={key === "attempts" ? "attempts" : "fail"}
                    style={{ height: (100 * p[key]) / peak + "%" }}
                  />
                </button>
              ))}
              {(i === 0 ||
                i === points.length - 1 ||
                i === Math.floor(days / 2)) && <small>{date}</small>}
            </div>
          );
        })}
      </div>
      <small>Current revision · Local dates · Includes retries</small>
      {undated > 0 && (
        <p>
          Missing creation date for {undated} defect{undated === 1 ? "" : "s"}.
          Excluded from chart.
        </p>
      )}
    </section>
  );
}

export function OverviewInsights({
  workspace,
  go,
  plan: p,
}: Props & { plan: ReturnType<typeof planningProgress> }) {
  const s = workspace.state;

  const groups = byTestType(s);
  const entries = workspace.history.slice(0, 6);
  const exit = s.planning?.criteria?.filter((c) => c.phase === "Exit") ?? [];
  const gates = s.cases.filter((c) => c.gate !== "optional");
  const latest = new Map(s.attempts.map((a) => [a.case, a.status]));
  const passed = gates.filter((c) => latest.get(c.id) === "pass").length;
  const checks = [
    ["Baseline", s.approved ? "Approved" : "Not approved", "Quality Gates"],
    ["Environment", s.ready ? "Ready" : "Pending", "Readiness"],
    [
      "Required gates",
      gates.length
        ? passed + " / " + gates.length + " passed"
        : "None configured",
      "Quality Gates",
    ],
    [
      "Exit criteria",
      exit.length
        ? exit.filter((c) => c.status === "Met").length +
          " / " +
          exit.length +
          " met"
        : "None defined",
      "Entry & Exit Criteria",
    ],
    ["Sign-off", s.signoff ? "Signed" : "Pending", "Release Decision"],
  ];
  return (
    <>
      <div className="ovColumns ovSection">
        <Trend workspace={workspace} go={go} />
        <section className="ovCard">
          <h2>Attempts by test type</h2>
          {groups.length ? (
            <>
              <div className="ovType">
                <span>Type</span>
                <small>Pass</small>
                <small>Fail</small>
                <small>Other</small>
              </div>
              {groups.map((row) => (
                <button
                  className="ovType"
                  key={row.page}
                  onClick={() => go(row.page)}
                >
                  <span>{row.page}</span>
                  <b>{row.pass}</b>
                  <b>{row.fail}</b>
                  <b>{row.other}</b>
                </button>
              ))}
              <small>
                Other includes blocked, skipped and unknown results.
              </small>
            </>
          ) : (
            <p>No attempts recorded in this revision.</p>
          )}
        </section>
      </div>
      <div className="ovColumns ovSection">
        <section className="ovCard">
          <h2>Effort & milestones</h2>
          <button
            className="ovLine"
            onClick={() => go("Resources & Estimation")}
          >
            Estimated effort
            <span>
              {p.hours ? hours.format(p.hours) + " h" : "No estimate"}
            </span>
            <ArrowRight />
          </button>
          <button
            className="ovLine"
            onClick={() => go("Resources & Estimation")}
          >
            Allocated time
            <span>
              {p.capacity === null
                ? "Not fully allocated"
                : hours.format(p.capacity) + " h"}
            </span>
            <ArrowRight />
          </button>
          {p.capacity !== null && p.hours > p.capacity && (
            <p>{hours.format(p.hours - p.capacity)} h above allocation.</p>
          )}
          <button
            className="ovLine"
            onClick={() => go("Schedule & Milestones")}
          >
            Milestones
            <span>
              {p.total
                ? p.done + " / " + p.total + " done · " + p.overdue + " overdue"
                : "None scheduled"}
            </span>
            <ArrowRight />
          </button>
          {p.remaining.slice(0, 3).map((r, i) => (
            <button
              className="ovLine"
              key={i}
              onClick={() => go("Schedule & Milestones")}
            >
              <small data-late={r.due < p.today}>{r.due}</small>
              <span>{r.title}</span>
              <small>{r.status}</small>
            </button>
          ))}
        </section>
        <section className="ovCard">
          <h2>Release readiness</h2>
          {checks.map(([label, value, page]) => (
            <button className="ovLine" key={label} onClick={() => go(page)}>
              {label}
              <span>{value}</span>
              <ArrowRight />
            </button>
          ))}
        </section>
      </div>
      <div className="ovSection ovCard">
        <div className="reqHeader">
          <h2>Recent activity</h2>
          <button onClick={() => go("Archive")}>
            View archive <ArrowRight />
          </button>
        </div>
        {!entries.length && <p>No recorded activity.</p>}
        {entries.map((e) => {
          const [label, page] = activityTarget(e);
          return (
            <button key={e.id} className="ovLine" onClick={() => go(page)}>
              {label}
              <span>{e.role}</span>
              <small>{timestamp.format(new Date(e.at))}</small>
              <ArrowRight />
            </button>
          );
        })}
      </div>
    </>
  );
}
