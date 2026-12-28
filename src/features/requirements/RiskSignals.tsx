import type { Risk } from "../../workspace";
import { overdue } from "./analysisDates";
import { level, score } from "./riskModel";

export const lacksTest = (risk: Risk) => score(risk) >= 10 && !risk.caseIds?.length;

export function RiskSignals({ risk }: { risk: Risk }) {
  const residual = risk.residualLikelihood && risk.residualImpact
    ? { likelihood: risk.residualLikelihood, impact: risk.residualImpact }
    : undefined;
  const complete = ["Mitigated", "Closed", "Accepted"].includes(risk.status) && !overdue(risk.acceptance?.until);
  return (
    <div className="analysisSignals">
      <small>Residual risk · {residual ? level(residual) + " " + score(residual) : "Unrated"}</small>
      {(risk.impact === 5 || risk.residualImpact === 5) && <small data-alert="true">Severe impact · 5</small>}
      {overdue(risk.acceptance?.until) && <small data-alert="true">Acceptance expired</small>}
      {lacksTest(risk) && <small data-alert="true">No linked test cases</small>}
      {!!risk.caseIds?.length && <small>{risk.caseIds.length} linked tests</small>}
      {risk.owner && <small>Owner · {risk.owner}</small>}
      {risk.dueDate && <small data-alert={!complete && overdue(risk.dueDate)}>
        {complete || !overdue(risk.dueDate) ? "Due" : "Overdue"} · <time dateTime={risk.dueDate}>{risk.dueDate}</time>
      </small>}
    </div>
  );
}
