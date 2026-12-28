import { useState } from "react";
import { ArrowRight, ChevronRight } from "lucide-react";
import { available } from "../hosted";
import type { Workspace } from "../workspace";
import {
  executionTrend,
  byTestType,
  activityTarget,
} from "./overviewModel";
import type { PlanRow } from "./planning/sections";
import { lifecycle } from "./overviewLifecycle";
import "./overview-insights.css";

type Props = { workspace: Workspace; go: (page: string) => void };
type Go = (page: string) => void;
type PlanningSummary = {
  hours: number;
  capacity: number | null;
  remaining: PlanRow[];
  overdue: number;
  lateDeliverables: number;
  lateActions: number;
  total: number;
  done: number;
  today: string;
};
type TestTypeCount = {
  page: string;
  pass: number;
  fail: number;
  other: number;
};
type ReadinessCheck = {
  label: string;
  value: string;
  page: string;
  tone: "ok" | "warn" | "idle";
};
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
  const stagesView = lifecycle(workspace)
    .map(({ stage, summary, items }) => ({
      stage,
      summary,
      items: items.filter((item) => available(item.page)),
    }))
    .filter(({ items }) => items.length > 0);
  const destinations = stagesView.reduce((n, { items }) => n + items.length, 0);
  return (
    <section
      className="oiPanel oiLifecycle"
      aria-label="Test lifecycle"
      data-stages={stagesView.length}
    >
      <header className="oiHead">
        <h2 className="oiTitle">Test lifecycle</h2>
        <span className="oiMeta">
          {stagesView.length} stages · {destinations} destinations
        </span>
      </header>
      {stagesView.length > 0 ? (
        <div className="oiStages">
          {stagesView.map(({ stage, summary, items }) => (
            <details className="oiStage" key={stage}>
              <summary>
                <span className="oiStageName">{stage}</span>
                <span className="oiStageSummary">{summary}</span>
                <ChevronRight aria-hidden="true" />
              </summary>
              <div className="oiStageItems">
                {items.map((item) => (
                  <button
                    type="button"
                    key={item.page}
                    className="oiItem"
                    onClick={() => go(item.page)}
                  >
                    <span className="oiItemName">{item.page}</span>
                    <span className="oiItemSummary">{item.summary}</span>
                    <ArrowRight aria-hidden="true" />
                  </button>
                ))}
              </div>
            </details>
          ))}
        </div>
      ) : (
        <p className="oiEmptyText">No project stages available.</p>
      )}
    </section>
  );
}

export function Trend({ workspace, go }: Props) {
  const [days, range] = useState<7 | 30>(7);
  const [activeDay, setActiveDay] = useState<number | null>(null);
  const { points, undated } = executionTrend(workspace.state, days);
  const totalAttempts = points.reduce((n, p) => n + p.attempts, 0);
  const totalDefects = points.reduce((n, p) => n + p.defects, 0);
  const hasWindow = totalAttempts + totalDefects > 0;
  const canRange = executionTrend(workspace.state, 30).points.some(
    (p) => p.attempts + p.defects > 0,
  );
  const peak = Math.max(1, ...points.flatMap((p) => [p.attempts, p.defects]));
  const active = activeDay === null ? undefined : points[activeDay];
  const labelledDays = new Set([0, days - 1]);
  if (days <= 7) labelledDays.add(Math.floor(days / 2));
  else for (let i = 5; i < days - 1; i += 5) labelledDays.add(i);
  const legend = [
    {
      key: "attempts" as const,
      label: "Attempts",
      total: totalAttempts,
      page: "Evidence",
      dot: "oiDotAttempts",
    },
    {
      key: "defects" as const,
      label: "New defects",
      total: totalDefects,
      page: "Defects",
      dot: "oiDotDefects",
    },
  ];
  return (
    <section className="oiPanel oiTrend" aria-label="Execution and defects">
      <header className="oiHead">
        <h2 className="oiTitle">Execution &amp; defects</h2>
        {canRange && (
          <div className="oiRange" role="group" aria-label="Trend range">
            {([7, 30] as const).map((n) => (
              <button
                type="button"
                key={n}
                aria-pressed={n === days}
                onClick={() => {
                  range(n);
                  setActiveDay(null);
                }}
              >
                {n} days
              </button>
            ))}
          </div>
        )}
      </header>
      {hasWindow ? (
        <>
          <div className="oiLegend">
            {legend.map(({ key, label, total, page, dot }) =>
              available(page) ? (
                <button
                  type="button"
                  key={key}
                  className="oiLegendBtn"
                  onClick={() => go(page)}
                >
                  <span className={`oiDot ${dot}`} aria-hidden="true" />
                  {label} <b>{total}</b>
                </button>
              ) : (
                <span key={key} className="oiLegendItem">
                  <span className={`oiDot ${dot}`} aria-hidden="true" />
                  {label} <b>{total}</b>
                </span>
              ),
            )}
          </div>
          <div className="oiPlotScroll">
            <div
              className="oiPlot"
              data-days={days}
              key={days}
              role="group"
              aria-label={`Daily attempts and new defects over the last ${days} days`}
            >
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
                  <div className="oiDay" key={date}>
                    <div className="oiDayBars">
                      {(["attempts", "defects"] as const).map((key) => {
                        const value = p[key];
                        if (!value)
                          return (
                            <span
                              key={key}
                              className="oiBarSlot oiBarSlotEmpty"
                              aria-hidden="true"
                            />
                          );
                        return (
                          <span className="oiBarSlot" key={key}>
                            <button
                              type="button"
                              className="oiBarBtn"
                              title={tip}
                              aria-label={
                                date +
                                ": " +
                                value +
                                " " +
                                (key === "attempts"
                                  ? "attempts"
                                  : "new defects")
                              }
                              onMouseEnter={() => setActiveDay(i)}
                              onMouseLeave={() => setActiveDay(null)}
                              onFocus={() => setActiveDay(i)}
                              onBlur={() => setActiveDay(null)}
                              onClick={() =>
                                go(key === "attempts" ? "Evidence" : "Defects")
                              }
                            >
                              <span
                                className={`oiBar oiBar-${key}`}
                                style={{
                                  transform: `scaleY(${value / peak})`,
                                }}
                              />
                            </button>
                          </span>
                        );
                      })}
                    </div>
                    <small className="oiDayLabel" aria-hidden="true">
                      {labelledDays.has(i) ? date : "\u00a0"}
                    </small>
                  </div>
                );
              })}
            </div>
          </div>
          <div className="oiReadout" aria-hidden="true">
            {active ? (
              <>
                <strong>{dateLabel.format(active.date)}</strong>
                <span>
                  <span className="oiDot oiDotAttempts" /> {active.attempts}{" "}
                  attempts
                </span>
                <span>
                  <span className="oiDot oiDotDefects" /> {active.defects} new
                  defects
                </span>
              </>
            ) : (
              <span>Hover or focus a bar for daily totals.</span>
            )}
          </div>
        </>
      ) : (
        <div className="oiEmpty">
          <p className="oiEmptyText">
            No attempts or new defects in the last {days} days.
          </p>
          <div className="oiActions">
            {available("Evidence") && (
              <button
                type="button"
                className="oiAction"
                onClick={() => go("Evidence")}
              >
                Open Evidence <ArrowRight aria-hidden="true" />
              </button>
            )}
            {available("Defects") && (
              <button
                type="button"
                className="oiAction"
                onClick={() => go("Defects")}
              >
                Open Defects <ArrowRight aria-hidden="true" />
              </button>
            )}
          </div>
        </div>
      )}
      {undated > 0 && (
        <p className="oiNote">
          Missing creation date for {undated} defect
          {undated === 1 ? "" : "s"}. Excluded from chart.
        </p>
      )}
      <p className="oiFootNote">
        Current revision · Local dates · Includes retries
      </p>
    </section>
  );
}

function TypeBreakdown({
  groups,
  go,
}: {
  groups: TestTypeCount[];
  go: Go;
}) {
  const total = groups.reduce((n, r) => n + r.pass + r.fail + r.other, 0);
  return (
    <section className="oiPanel oiTypes" aria-label="Attempts by test type">
      <header className="oiHead">
        <h2 className="oiTitle">Attempts by test type</h2>
        {groups.length > 0 && (
          <span className="oiMeta">
            {total} attempt{total === 1 ? "" : "s"}
          </span>
        )}
      </header>
      {groups.length ? (
        <>
          <div className="oiType oiTypeHead" aria-hidden="true">
            <span>Type</span>
            <small>Pass</small>
            <small>Fail</small>
            <small>Other</small>
          </div>
          <div className="oiTypeList">
            {groups.map((row) => {
              const canOpen = available(row.page);
              const content = (
                <>
                  <span className="oiTypeName">{row.page}</span>
                  <b className="oiCountPass">{row.pass}</b>
                  <b className="oiCountFail">{row.fail}</b>
                  <b className="oiCountOther">{row.other}</b>
                </>
              );
              return canOpen ? (
                <button
                  type="button"
                  className="oiType oiTypeRow"
                  key={row.page}
                  aria-label={`${row.page}: ${row.pass} passed, ${row.fail} failed, ${row.other} other. Open ${row.page}`}
                  onClick={() => go(row.page)}
                >
                  {content}
                </button>
              ) : (
                <div
                  className="oiType oiTypeRow oiTypeStatic"
                  key={row.page}
                >
                  {content}
                </div>
              );
            })}
          </div>
          <p className="oiFinePrint">
            Other includes blocked, skipped and unknown results.
          </p>
        </>
      ) : (
        <div className="oiEmpty">
          <p className="oiEmptyText">No attempts recorded in this revision.</p>
          {available("Evidence") && (
            <div className="oiActions">
              <button
                type="button"
                className="oiAction"
                onClick={() => go("Evidence")}
              >
                Open Evidence <ArrowRight aria-hidden="true" />
              </button>
            </div>
          )}
        </div>
      )}
    </section>
  );
}

function PlanningPanel({
  plan: p,
  hasPlanning,
  go,
}: {
  plan: PlanningSummary;
  hasPlanning: boolean;
  go: Go;
}) {
  const resourcePage = "Resources & Estimation";
  const schedulePage = "Schedule & Milestones";
  const canResources = available(resourcePage);
  const canSchedule = available(schedulePage);
  const effort: [string, string][] = [
    [
      "Estimated effort",
      p.hours ? hours.format(p.hours) + " h" : "No estimate",
    ],
    [
      "Allocated time",
      p.capacity === null
        ? "Not fully allocated"
        : hours.format(p.capacity) + " h",
    ],
  ];
  const milestones = p.remaining.slice(0, 3).map((r, i) => ({ row: r, i }));
  return (
    <section className="oiPanel oiPlanning" aria-label="Effort and milestones">
      <header className="oiHead">
        <h2 className="oiTitle">Effort &amp; milestones</h2>
      </header>
      {!hasPlanning ? (
        <div className="oiEmpty">
          <p className="oiEmptyText">
            No effort, allocation or milestones planned yet.
          </p>
          <div className="oiActions">
            {canResources && (
              <button
                type="button"
                className="oiAction"
                onClick={() => go(resourcePage)}
              >
                Resources &amp; Estimation <ArrowRight aria-hidden="true" />
              </button>
            )}
            {canSchedule && (
              <button
                type="button"
                className="oiAction"
                onClick={() => go(schedulePage)}
              >
                Schedule &amp; Milestones <ArrowRight aria-hidden="true" />
              </button>
            )}
          </div>
        </div>
      ) : (
        <>
          <div className="oiStatsGrid">
            {effort.map(([label, value]) => {
              const content = (
                <>
                  <span className="oiStatText">
                    <span className="oiStatLabel">{label}</span>
                    <strong className="oiStatValue">{value}</strong>
                  </span>
                  {canResources && <ArrowRight aria-hidden="true" />}
                </>
              );
              return canResources ? (
                <button
                  type="button"
                  key={label}
                  className="oiStat"
                  onClick={() => go(resourcePage)}
                >
                  {content}
                </button>
              ) : (
                <div key={label} className="oiStat oiStatic">
                  {content}
                </div>
              );
            })}
          </div>
          {p.capacity !== null && p.capacity > 0 && (
            <div
              className="oiMeter"
              data-over={p.hours > p.capacity}
              aria-hidden="true"
            >
              <span
                style={{
                  width:
                    Math.min(100, (100 * p.hours) / p.capacity) + "%",
                }}
              />
            </div>
          )}
          {p.capacity !== null && p.hours > p.capacity && (
            <p className="oiWarn">
              {hours.format(p.hours - p.capacity)} h above allocation.
            </p>
          )}
          <div className="oiMilestones">
            {canSchedule ? (
              <button
                type="button"
                className="oiMilestoneHead"
                onClick={() => go(schedulePage)}
              >
                <span className="oiStatText">
                  <span className="oiStatLabel">Milestones</span>
                  <strong className="oiStatValue">
                    {p.total
                      ? p.done +
                        " / " +
                        p.total +
                        " done · " +
                        p.overdue +
                        " overdue"
                      : "None scheduled"}
                  </strong>
                </span>
                <ArrowRight aria-hidden="true" />
              </button>
            ) : (
              <div className="oiMilestoneHead oiStatic">
                <span className="oiStatText">
                  <span className="oiStatLabel">Milestones</span>
                  <strong className="oiStatValue">
                    {p.total
                      ? p.done +
                        " / " +
                        p.total +
                        " done · " +
                        p.overdue +
                        " overdue"
                      : "None scheduled"}
                  </strong>
                </span>
              </div>
            )}
            {milestones.map(({ row: r, i }) => {
              const late = r.due < p.today;
              const content = (
                <>
                  <small className="oiDue" data-late={late}>
                    {r.due}
                    {late ? " · late" : ""}
                  </small>
                  <span className="oiMilestoneTitle">{r.title}</span>
                  <small className="oiMilestoneStatus">{r.status}</small>
                </>
              );
              return canSchedule ? (
                <button
                  type="button"
                  key={r.title + "-" + i}
                  className="oiMilestone"
                  onClick={() => go(schedulePage)}
                >
                  {content}
                </button>
              ) : (
                <div key={r.title + "-" + i} className="oiMilestone">
                  {content}
                </div>
              );
            })}
          </div>
        </>
      )}
    </section>
  );
}

function ReadinessPanel({
  checks,
  go,
}: {
  checks: ReadinessCheck[];
  go: Go;
}) {
  return (
    <section className="oiPanel oiReadiness" aria-label="Release readiness">
      <header className="oiHead">
        <h2 className="oiTitle">Release readiness</h2>
      </header>
      <div className="oiChecks">
        {checks.map(({ label, value, page, tone }) => {
          const canOpen = available(page);
          const content = (
            <>
              <span
                className={`oiStatusDot oiStatus-${tone}`}
                aria-hidden="true"
              />
              <span className="oiCheckLabel">{label}</span>
              <span className="oiCheckValue">{value}</span>
              {canOpen && <ArrowRight className="oiCheckArrow" aria-hidden="true" />}
            </>
          );
          return canOpen ? (
            <button
              type="button"
              className="oiCheck"
              key={label}
              onClick={() => go(page)}
            >
              {content}
            </button>
          ) : (
            <div key={label} className="oiCheck oiCheckStatic">
              {content}
            </div>
          );
        })}
      </div>
    </section>
  );
}

function ActivityPanel({
  entries,
  go,
}: {
  entries: Workspace["history"];
  go: Go;
}) {
  const archive = available("Archive");
  return (
    <section className="oiPanel oiActivity" aria-label="Recent activity">
      <header className="oiHead">
        <h2 className="oiTitle">Recent activity</h2>
        {archive && entries.length > 0 && (
          <button
            type="button"
            className="oiHeadLink"
            onClick={() => go("Archive")}
          >
            View archive <ArrowRight aria-hidden="true" />
          </button>
        )}
      </header>
      {!entries.length ? (
        <div className="oiEmpty">
          <p className="oiEmptyText">No recorded activity.</p>
          {archive && (
            <div className="oiActions">
              <button
                type="button"
                className="oiAction"
                onClick={() => go("Archive")}
              >
                Open Archive <ArrowRight aria-hidden="true" />
              </button>
            </div>
          )}
        </div>
      ) : (
        <div className="oiActivityList scrollRegion" role="region" aria-label="Recent activity entries" tabIndex={0}>
          {entries.map((e) => {
            const [label, page] = activityTarget(e);
            const canOpen = available(page);
            const content = (
              <>
                <span className="oiActivityLabel">{label}</span>
                <span className="oiActivityRole">{e.role}</span>
                <small className="oiActivityTime">
                  {timestamp.format(new Date(e.at))}
                </small>
                {canOpen && (
                  <ArrowRight
                    className="oiActivityArrow"
                    aria-hidden="true"
                  />
                )}
              </>
            );
            return canOpen ? (
              <button
                type="button"
                key={e.id}
                className="oiActivityRow"
                onClick={() => go(page)}
              >
                {content}
              </button>
            ) : (
              <div key={e.id} className="oiActivityRow oiActivityStatic">
                {content}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}

export function OverviewInsights({
  workspace,
  go,
  plan: p,
}: Props & { plan: PlanningSummary }) {
  const s = workspace.state;
  const groups = byTestType(s);
  const entries = workspace.history.slice(0, 6);
  const exit = s.planning?.criteria?.filter((c) => c.phase === "Exit") ?? [];
  const gates = s.cases.filter((c) => c.gate !== "optional");
  const latest = new Map(s.attempts.map((a) => [a.case, a.status]));
  const passed = gates.filter(
    (c) => !c.needsRetest && latest.get(c.id) === "pass",
  ).length;
  const exitMet = exit.filter((c) => c.status === "Met").length;
  const checks: ReadinessCheck[] = [
    {
      label: "Baseline",
      value: s.approved ? "Approved" : "Not approved",
      page: "Quality Gates",
      tone: s.approved ? "ok" : "warn",
    },
    {
      label: "Environment",
      value: s.ready ? "Ready" : "Pending",
      page: "Readiness",
      tone: s.ready ? "ok" : "warn",
    },
    {
      label: "Required gates",
      value: gates.length
        ? passed + " / " + gates.length + " passed"
        : "None configured",
      page: "Quality Gates",
      tone:
        gates.length === 0 ? "idle" : passed === gates.length ? "ok" : "warn",
    },
    {
      label: "Exit criteria",
      value: exit.length
        ? exitMet + " / " + exit.length + " met"
        : "None defined",
      page: "Entry & Exit Criteria",
      tone: exit.length === 0 ? "idle" : exitMet === exit.length ? "ok" : "warn",
    },
    {
      label: "Sign-off",
      value: s.signoff ? "Signed" : "Pending",
      page: "Release Decision",
      tone: s.signoff ? "ok" : "warn",
    },
  ];
  const hasPlanning =
    (s.planning?.resources?.length ?? 0) > 0 || p.total > 0;
  return (
    <div className="oiInsights">
      <div className="oiGrid">
        <Trend workspace={workspace} go={go} />
        <TypeBreakdown groups={groups} go={go} />
        <PlanningPanel plan={p} hasPlanning={hasPlanning} go={go} />
        <ReadinessPanel checks={checks} go={go} />
        <ActivityPanel entries={entries} go={go} />
      </div>
    </div>
  );
}
