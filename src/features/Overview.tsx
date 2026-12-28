import { isPerformance } from "./caseTypes";
import { isTauri } from "@tauri-apps/api/core";
import { ProgressOverview } from "./ProgressOverview";
import { Lifecycle, OverviewInsights } from "./OverviewInsights";
import { RemoveProject } from "./RemoveProject";
import {
  Activity,
  ArrowRight,
  ArrowUpRight,
  CircleAlert,
  CircleCheck,
  Clock,
  Download,
  FileCheck,
  FlaskConical,
  Folder,
  FolderOpen,
  FolderPlus,
  Globe2,
  LayoutDashboard,
  ListChecks,
  Play,
  ShieldAlert,
  ShieldCheck,
  type LucideIcon,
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
  const actions = (
    <div className="homeActions">
      {!isTauri() && (
        <button
          className="homeAction"
          onClick={() => location.assign("?shared")}
        >
          <span className="homeActionIcon">
            <Globe2 />
          </span>
          <span className="homeActionCopy">
            <strong>Shared projects</strong>
            <small>Open shared work in this browser</small>
          </span>
          <ArrowUpRight />
        </button>
      )}
      <button
        className="homeAction homeOpen"
        disabled={manager.pending}
        onClick={manager.openFolder}
      >
        <span className="homeActionIcon">
          <FolderPlus />
        </span>
        <span className="homeActionCopy">
          <strong>Open local folder</strong>
          <small>Save project data in .probem beside your files</small>
        </span>
        <ArrowRight />
      </button>
      <button className="homeAction" onClick={start}>
        <span className="homeActionIcon">
          <Play />
        </span>
        <span className="homeActionCopy">
          <strong>Temporary workspace</strong>
          <small>Explore without saving; cleared when this window reloads</small>
        </span>
        <ArrowRight />
      </button>
    </div>
  );
  return (
    <section className="probemHome">
      <header className="homeHero">
        <span className="homeKicker">
          <LayoutDashboard /> Workspace
        </span>
        <h1>Overview</h1>
        <p>
          Choose a project to resume, open a local folder, or start a temporary
          workspace.
        </p>
      </header>
      {actions}
      {manager.items.length > 0 ? (
        <section className="homeProjects" aria-label="Projects">
          <div className="homeSectionHead">
            <h2>Projects</h2>
            <small>
              {manager.openProjects.length} open · {manager.items.length} total
            </small>
          </div>
          <div className="homeProjectList">
            {manager.items.map((p) => (
              <div className="resumeProject" key={p.id} data-open={p.open}>
                <button
                  disabled={manager.pending}
                  onClick={() => manager.visit(p.id)}
                >
                  <span className="projectMark" data-open={p.open}>
                    {p.open ? <FolderOpen /> : <Folder />}
                  </span>
                  <span className="resumeProjectCopy">
                    <strong>{p.name}</strong>
                    <span>{p.folder ?? "Session only"}</span>
                  </span>
                  <small className="projectState">
                    {p.open ? "Open" : "Recent"}
                  </small>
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
        </section>
      ) : (
        <section className="homeEmpty" aria-label="No projects yet">
          <span className="homeEmptyIcon">
            <FolderPlus />
          </span>
          <div>
            <h2>No projects yet</h2>
            <p>
              Open a local folder to keep requirements and evidence in a
              .probem folder, or use a temporary workspace that clears when
              this window reloads.
            </p>
          </div>
        </section>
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
  const tiles: {
    label: string;
    n: number;
    total: number;
    target: string;
    icon: LucideIcon;
  }[] = [];
  if (m.total > 0) {
    tiles.push(
      {
        label: "Requirements mapped",
        n: m.mapped,
        total: m.total,
        target: "Traceability",
        icon: ListChecks,
      },
      {
        label: "With test evidence",
        n: evidence,
        total: m.total,
        target: "Evidence",
        icon: FileCheck,
      },
    );
  }
  if (m.planned > 0) {
    tiles.push({
      label: "Cases passed",
      n: m.outcomes[0].count,
      total: m.planned,
      target: "Metrics & Analytics",
      icon: CircleCheck,
    });
  }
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
  const attention = focus.filter(([n]) => n > 0);
  const showAttention = !viewer && (!empty || attention.length > 0);
  const hasAttention = attention.length > 0 || m.gaps.length > 0;
  const signed = !!s.signoff.trim();
  const decision = s.decision.trim();
  const releaseLabel = decision
    ? decision + (signed ? " · Signed" : " · Unsigned")
    : signed
      ? "Signed decision"
      : "No release decision";
  const releaseState = signed
    ? decision === "No-go"
      ? "hold"
      : "signed"
    : "pending";
  return (
    <section className="register projectOverview">
      <header className="ovHero">
        <div className="ovHeroMain">
          <span className="ovKicker">
            <LayoutDashboard /> Project overview
          </span>
          <h1>{project}</h1>
          <div className="ovMeta">
            <span>Revision {s.revision}</span>
            <span>{s.build ? "Build " + s.build : "No target build"}</span>
            {temporary && (
              <span className="ovMetaFlag">
                <Clock /> Session only
              </span>
            )}
            {viewer && <span className="ovMetaFlag">Read-only</span>}
          </div>
        </div>
        <div className="ovHeroActions">
          <button
            className="ovDownload"
            onClick={onDownload}
            aria-haspopup="dialog"
          >
            <Download /> Download report
          </button>
          <button
            className="ovRelease releaseLink"
            data-state={releaseState}
            onClick={() => go("Release Decision")}
            title="Open Release Decision"
          >
            {signed && decision !== "No-go" ? (
              <ShieldCheck />
            ) : signed ? (
              <ShieldAlert />
            ) : (
              <Clock />
            )}
            <span>
              <small>Release decision</small>
              <strong>{releaseLabel}</strong>
            </span>
            <ArrowUpRight />
          </button>
        </div>
      </header>
      {viewer && (
        <div className="ovViewer">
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
        </div>
      )}
      {!empty && !viewer && tiles.length > 0 && (
        <div className="ovTiles">
          {tiles.map(({ label, n, total, target, icon: Icon }) => (
            <button
              className="ovTile"
              key={label}
              onClick={() => go(target)}
            >
              <span className="ovTileIcon">
                <Icon />
              </span>
              <span className="ovTileLabel">{label}</span>
              <ArrowUpRight className="ovTileArrow" />
              <strong>
                {n} <small>/ {total}</small>
              </strong>
              <progress max={total || 1} value={n} aria-hidden="true" />
            </button>
          ))}
        </div>
      )}
      {empty && (
        <section className="ovFirstSteps" aria-label="First steps">
          <div className="ovFirstCopy">
            <span className="ovFirstIcon">
              <ListChecks />
            </span>
            <div>
              <h2>No active requirements yet</h2>
              <p>
                Record the behavior you expect, link a test case, then attach
                evidence. Stages stay open in any order.
              </p>
            </div>
          </div>
          <div className="ovFirstActions">
            <button className="primary" onClick={() => go("Details")}>
              Open requirements <ArrowRight />
            </button>
            <button onClick={() => go("Traceability")}>
              Traceability <ArrowUpRight />
            </button>
            <button onClick={() => go("Manual Testing")}>
              Manual Testing <ArrowUpRight />
            </button>
          </div>
        </section>
      )}
      {(showAttention || !empty) && (
        <div className="ovDashboardGrid">
          {showAttention && (
            <section
              className="ovPanel ovAttention"
              aria-label="Needs attention"
              data-clear={!hasAttention}
            >
              <div className="ovPanelHead">
                <h2 className="ovPanelTitle">
                  {hasAttention ? <CircleAlert /> : <ShieldCheck />} Needs
                  attention
                </h2>
              </div>
              {!hasAttention ? (
                <p className="ovAttentionClear">
                  No evidence gaps, failed cases, open defects, blocking
                  questions or high risks.
                </p>
              ) : (
                <>
                  {attention.length > 0 && (
                    <div className="ovAttentionList">
                      {attention.map(([, text, target]) => (
                        <button
                          className="ovLine ovAttentionLine"
                          key={text}
                          onClick={() => go(target)}
                        >
                          <span>{text}</span>
                          <small>{target}</small>
                          <ArrowRight />
                        </button>
                      ))}
                    </div>
                  )}
                  {m.gaps.length > 0 && (
                    <details className="ovGaps">
                      <summary>Requirements without evidence</summary>
                      <div className="ovGapList">
                        {m.gaps.map(({ requirement: r, cases }) => (
                          <button
                            className="ovLine ovGap"
                            key={r.id}
                            onClick={() =>
                              go(
                                !cases.length
                                  ? "Traceability"
                                  : cases.every((c) =>
                                        isPerformance(c.test),
                                      )
                                    ? cases[0].test.key === "k6"
                                      ? "k6"
                                      : "JMeter"
                                    : "Manual Testing",
                              )
                            }
                          >
                            <small>{code(r.id)}</small>
                            <span>{r.title}</span>
                            <small>
                              {cases.length ? "No evidence" : "Unmapped"}
                            </small>
                            <ArrowRight />
                          </button>
                        ))}
                      </div>
                    </details>
                  )}
                </>
              )}
            </section>
          )}
          {!empty &&
            (m.planned > 0 ? (
              <section className="ovPanel ovResults" aria-label="Latest results">
                <div className="ovPanelHead">
                  <h2 className="ovPanelTitle">
                    <Activity /> Latest results
                  </h2>
                </div>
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
                <div className="ovOutcomeList">
                  {m.outcomes.map((o) => (
                    <div
                      className="ovOutcome"
                      key={o.id}
                      data-zero={o.count === 0}
                    >
                      <i data-kind={o.id} aria-hidden="true" />
                      <span>{o.label}</span>
                      <b>{o.count}</b>
                      <small>
                        {m.planned
                          ? Math.round((100 * o.count) / m.planned) + "%"
                          : "0%"}
                      </small>
                    </div>
                  ))}
                </div>
                <button className="ovLink" onClick={() => go("Evidence")}>
                  View evidence <ArrowRight />
                </button>
              </section>
            ) : (
              <section
                className="ovPanel ovResults ovResultsEmpty"
                aria-label="Latest results"
              >
                <div className="ovPanelHead">
                  <h2 className="ovPanelTitle">
                    <Activity /> Latest results
                  </h2>
                </div>
                <div className="ovEmptyState">
                  <FlaskConical />
                  <p>
                    No test cases yet. Link a case to a requirement to start
                    collecting results.
                  </p>
                </div>
                <button className="ovLink" onClick={() => go("Traceability")}>
                  Open traceability <ArrowRight />
                </button>
              </section>
            ))}
        </div>
      )}
      <section className="ovLifecyclePanel" aria-label="Test lifecycle">
        <Lifecycle workspace={workspace} go={go} />
        <button className="ovLink" onClick={() => go("Reports")}>
          Open reports <ArrowRight />
        </button>
      </section>
      <OverviewInsights plan={plan} workspace={workspace} go={go} />
    </section>
  );
}
