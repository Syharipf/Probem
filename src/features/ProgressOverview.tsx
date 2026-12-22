import type { Workspace } from "../workspace";
import type { StageDocument } from "./stlcDocuments";
import "./progressOverview.css";

type Summary = {
  metrics: Omit<Workspace["state"]["metrics"], "retries">;
  decision: string;
  signed: boolean;
  approved: boolean;
  ready: boolean;
  defects: number;
  blockers: number;
  risks: number;
};
export function sharedSummary(reports: StageDocument[]): Summary | null {
  const rows = (stage: string, section: string) =>
    reports
      .find((r) => r.stage === stage)
      ?.sections.find((s) => s.name === section)?.rows ?? [];
  const m = rows("Execution", "Execution metrics")[0];
  const release = rows("Closure", "Release decision")[0];
  if (!m || !release) return null;
  const counts = [m.Mapped, m.Requirements, m.Cases, m.Conclusive, m.Passed];
  if (
    !counts.every(
      (n) => typeof n === "number" && Number.isSafeInteger(n) && n >= 0,
    )
  )
    return null;
  const [mapped, total, planned, conclusive, passes] = counts.map(Number);
  if (mapped > total || passes > conclusive || conclusive > planned)
    return null;
  return {
    metrics: { mapped, total, planned, conclusive, passes },
    decision: String(release.Decision ?? ""),
    signed: release.Signed === true,
    approved: release["Baseline approved"] === true,
    ready: release.Ready === true,
    defects: rows("Execution", "Defects").filter(
      (d) => d.Defect && d.Status !== "closed",
    ).length,
    blockers: rows("Analysis", "Clarifications").filter(
      (q) => q.Blocking === true && q.Status !== "Resolved",
    ).length,
    risks: rows("Analysis", "Risk register").filter(
      (r) =>
        (r.Status === "Open" || r.Status === "Mitigating") &&
        Number(r.Impact) * Number(r.Likelihood) >= 10,
    ).length,
  };
}

export function ProgressOverview({ summary }: { summary: Summary | null }) {
  if (!summary) return <p>Progress data unavailable.</p>;
  const {
    decision,
    signed,
    approved,
    ready,
    metrics: m,
    defects,
    blockers,
    risks,
  } = summary;
  const failed = m.conclusive - m.passes;
  const pending = m.planned - m.conclusive;
  const state =
    decision === "Go"
      ? signed
        ? "Release approved"
        : "Ready for release review"
      : decision === "Conditional"
        ? signed
          ? "Approved with conditions"
          : "Conditions need review"
        : decision === "No-go"
          ? "Release on hold"
          : "No release decision";
  const steps = [
    !approved && "QA Lead needs to approve the test plan.",
    !ready && "The test environment has not been confirmed ready.",
    blockers > 0 && `Blocking questions to resolve: ${blockers}.`,
    risks > 0 && `High or critical risks still open: ${risks}.`,
    defects > 0 && `Unresolved defects: ${defects}.`,
    failed > 0 &&
      `Tests that failed: ${failed}. Review the results with the team.`,
    pending > 0 &&
      `Tests without a pass or fail result: ${pending}. This includes blocked and skipped tests.`,
    !m.planned && "No tests have been planned yet.",
    m.total > m.mapped && `Requirements without a test: ${m.total - m.mapped}.`,
  ].filter(Boolean);
  const stats: [string, number, number][] = [
    ["Requirements linked to tests", m.mapped, m.total],
    ["Tests with a final result", m.conclusive, m.planned],
    ["Tests passed", m.passes, m.planned],
  ];
  return (
    <section className="progressOverview" aria-label="Project overview">
      <h3>{state}</h3>
      <small>
        {signed ? "Signed decision" : "Not signed yet"} ·{" "}
        {decision || "Pending"}
      </small>
      <div className="progressNumbers">
        {stats.map(([label, n, total]) => (
          <div key={label}>
            <strong>
              {n} / {total}
            </strong>{" "}
            {total > 0 && <small>{Math.round((100 * n) / total)}%</small>}
            <progress aria-label={label} max={total || 1} value={n} />
            {label}
          </div>
        ))}
      </div>
      {steps.length > 0 && (
        <>
          <b>Needs attention</b>
          <ul>
            {steps.map((s) => (
              <li key={String(s)}>{s}</li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
