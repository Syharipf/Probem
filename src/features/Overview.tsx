import { isTauri } from "@tauri-apps/api/core";
import { ProgressOverview } from "./ProgressOverview";
import { Lifecycle, OverviewInsights } from "./OverviewInsights";
import { RemoveProject } from "./RemoveProject";
import {
  ArrowRight,
  Download,
  ArrowUpRight,
  Folder,
  FolderOpen,
  FolderPlus,
} from "lucide-react";
import type { ProjectManager } from "../projects";
import type { Workspace } from "../workspace";
import { overviewMetrics, planningProgress } from "./overviewModel";
import { code } from "./requirements/model";
import "./overview.css";

export function WorkspaceHome({
  manager,
  remove,
  start,
}: {
  manager: ProjectManager;
  remove: (id: string) => void;
  start: () => void;
}) {
  return (
    <section className="probemHome">
      <div className="homeIntro">
        <h1>Overview</h1>
        <div className="homeActions">
          {!isTauri() && (
            <button onClick={() => location.assign("?shared")}>
              Shared projects <ArrowUpRight />
            </button>
          )}
          <button
            className="homeOpen"
            disabled={manager.pending}
            onClick={manager.openFolder}
          >
            <FolderPlus />
            Open local folder
          </button>
          <button onClick={start}>
            Temporary workspace
            <ArrowRight />
          </button>
        </div>
      </div>
      {manager.items.length > 0 && (
        <div className="resumeList">
          <h2>
            Projects{" "}
            <small>
              {manager.openProjects.length} open · {manager.items.length} total
            </small>
          </h2>
          {manager.items.map((p) => (
            <div className="resumeProject" key={p.id}>
              <button
                disabled={manager.pending}
                onClick={() => manager.visit(p.id)}
              >
                {p.open ? <FolderOpen /> : <Folder />}
                <strong>{p.name}</strong>
                <span>{p.folder ?? "Session only"}</span>
                <small>{p.open ? "Open" : "Recent"}</small>
                <ArrowUpRight />
              </button>
              <RemoveProject
                project={p}
                disabled={manager.pending}
                remove={remove}
              />
            </div>
          ))}
        </div>
      )}
      {!manager.items.length && (
        <div className="resumeList">
          <h2>No projects yet</h2>
          <p>
            Open a folder to save testing data locally. Temporary work is
            cleared when this window reloads.
          </p>
        </div>
      )}
    </section>
  );
}
type Props = {
  workspace: Workspace;
  project: string;
  viewer: boolean;
  onDownload: () => void;
  go: (page: string) => void;
  temporary: boolean;
};
export function Overview({
  workspace,
  go,
  project,
  temporary,
  viewer,
  onDownload,
}: Props) {
  const s = workspace.state;
  const m = overviewMetrics(s);
  const plan = planningProgress(s);
  const evidence = m.total - m.gaps.length;
  const stats: [string, number, number, string][] = [
    ["Requirements mapped", m.mapped, m.total, "Traceability"],
    ["With test evidence", evidence, m.total, "Evidence"],
    ["Cases passed", m.outcomes[0].count, m.planned, "Metrics & Analytics"],
  ];
  const count = (n: number, singular: string, plural: string) =>
    n + " " + (n === 1 ? singular : plural);
  const focus: [number, string, string][] = [
    [
      plan.overdue,
      count(plan.overdue, "milestone is overdue.", "milestones are overdue."),
      "Schedule & Milestones",
    ],
    [
      plan.lateDeliverables,
      count(
        plan.lateDeliverables,
        "deliverable is overdue.",
        "deliverables are overdue.",
      ),
      "Deliverables",
    ],
    [
      plan.lateActions,
      count(
        plan.lateActions,
        "mitigation action is overdue.",
        "mitigation actions are overdue.",
      ),
      "Risk Mitigation",
    ],
    [
      m.failures,
      count(m.failures, "test case failed.", "test cases failed."),
      "Evidence",
    ],
    [
      m.defects,
      count(m.defects, "defect remains open.", "defects remain open."),
      "Defects",
    ],
    [
      m.blockers,
      count(m.blockers, "question blocks testing.", "questions block testing."),
      "Open Questions",
    ],
    [
      m.risks,
      count(
        m.risks,
        "high or critical risk remains.",
        "high or critical risks remain.",
      ),
      "Risk Register",
    ],
    [
      m.gaps.length,
      count(
        m.gaps.length,
        "requirement lacks test evidence.",
        "requirements lack test evidence.",
      ),
      "Traceability",
    ],
  ];
  const empty = !m.total && !m.planned;
  return (
    <section className="register projectOverview">
      <div className="reqHeader">
        <div>
          <h1>Overview</h1>
          <div className="ovMeta">
            {project} · Revision {s.revision} · {s.build || "No target build"}
            {temporary && " · Session only"}
          </div>
        </div>
        <div className="reportActions">
          <button onClick={onDownload} aria-haspopup="dialog">
            <Download /> Download report
          </button>
          <button
            onClick={() => go("Release Decision")}
            className="releaseLink"
          >
            {s.approved && !temporary ? s.decision : "Release not approved"}
            <ArrowUpRight />
          </button>
        </div>
      </div>
      {viewer && (
        <ProgressOverview
          summary={{
            metrics: s.metrics,
            decision: s.decision,
            approved: s.approved,
            ready: s.ready,
            signed: !!s.signoff,
            defects: m.defects,
            risks: m.risks,
            blockers: m.blockers,
          }}
        />
      )}
      {empty && (
        <div className="firstTest ovCard">
          <h2>No active requirements.</h2>
          <p>
            Record the behavior you expect, then link a test case to its
            requirement.
          </p>
          <button className="primary" onClick={() => go("Details")}>
            Open requirements <ArrowRight />
          </button>
        </div>
      )}
      {!empty && !viewer && (
        <div className="ovStats">
          {stats.map(([label, n, total, target]) => (
            <button className="ovCard" key={label} onClick={() => go(target)}>
              <div>
                {label}
                <ArrowUpRight />
              </div>
              <strong>
                {n} <small>/ {total}</small>
              </strong>
              <progress max={total || 1} value={n} aria-label={label} />
            </button>
          ))}
        </div>
      )}
      <div className="ovColumns">
        <div className="ovStack">
          {!viewer && (!empty || focus.some(([n]) => n > 0)) && (
            <section className="ovCard">
              <h2>Needs attention</h2>
              {focus.every(([n]) => !n) && (
                <p>
                  No evidence gaps, failed cases, open defects, blocking
                  questions or high risks.
                </p>
              )}
              {focus
                .filter(([n]) => n > 0)
                .map(([, text, target]) => (
                  <button
                    className="ovLine"
                    key={target}
                    onClick={() => go(target)}
                  >
                    {text}
                    <ArrowRight />
                  </button>
                ))}
              {m.gaps.length > 0 && (
                <details>
                  <summary>Requirements without evidence</summary>
                  {m.gaps.map(({ requirement: r, cases }) => (
                    <button
                      className="ovLine"
                      key={r.id}
                      onClick={() =>
                        go(
                          !cases.length
                            ? "Traceability"
                            : cases.every((c) => c.test.gate === "latency")
                              ? cases[0].test.key === "k6"
                                ? "k6"
                                : "JMeter"
                              : "Manual Testing",
                        )
                      }
                    >
                      <small>{code(r.id)}</small>
                      <span>{r.title}</span>
                      <small>{cases.length ? "No evidence" : "Unmapped"}</small>
                    </button>
                  ))}
                </details>
              )}
            </section>
          )}
          <section className="ovCard">
            <h2>Latest results</h2>
            {m.planned > 0 ? (
              <>
                <div className="ovBar" aria-hidden="true">
                  {m.outcomes
                    .filter((o) => o.count)
                    .map((o) => (
                      <i
                        key={o.id}
                        data-kind={o.id}
                        style={{ flex: o.count }}
                      />
                    ))}
                </div>
                <div className="ovLegend">
                  {m.outcomes.map((o) => (
                    <div key={o.id}>
                      <i data-kind={o.id} />
                      {o.label} <b>{o.count}</b>
                    </div>
                  ))}
                </div>
              </>
            ) : (
              <p>No test cases yet.</p>
            )}
            <button className="ovLink" onClick={() => go("Evidence")}>
              View evidence <ArrowRight />
            </button>
          </section>
        </div>
        <section className="ovCard">
          <Lifecycle workspace={workspace} go={go} />
          <button className="ovLink" onClick={() => go("Reports")}>
            Open reports <ArrowRight />
          </button>
        </section>
      </div>
      <OverviewInsights plan={plan} workspace={workspace} go={go} />
    </section>
  );
}
