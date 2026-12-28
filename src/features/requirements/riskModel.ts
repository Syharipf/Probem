import type { Risk } from "../../workspace";
import { overdue } from "./analysisDates";

export const likelihoods = [
  "Rare",
  "Unlikely",
  "Possible",
  "Likely",
  "Almost certain",
];
export const impacts = ["Negligible", "Minor", "Moderate", "Major", "Severe"];
export type Rating = Pick<Risk, "likelihood" | "impact">;
export const score = (r: Rating) => r.likelihood * r.impact;
export const level = (r: Rating) =>
  score(r) >= 20
    ? "Critical"
    : score(r) >= 10
      ? "High"
      : score(r) >= 5
        ? "Medium"
        : "Low";
export const matches = (r: Rating, cell?: Rating) =>
  !cell || (r.likelihood === cell.likelihood && r.impact === cell.impact);

export const riskCode = (id: number) => "R-" + String(id).padStart(3, "0");
export const unresolved = (risk: Risk) =>
  risk.status === "Open" || risk.status === "Mitigating" || risk.status === "Pending approval" || overdue(risk.acceptance?.until);
export const urgent = (risk: Risk) => unresolved(risk) && score(risk) >= 10;
export const missingMitigation = (risk: Risk) =>
  urgent(risk) && !risk.mitigation.trim();
