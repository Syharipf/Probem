import type { Scope } from "../../workspace";
import type { PlanRow } from "./sections";

export function exitChoices(criteria: PlanRow[] = []) {
  const choices = new Map<string, string>();
  for (const row of criteria.filter((row) => row.phase === "Exit"))
    choices.set(row.id || "title:" + row.title, row.title);
  return [...choices].map(([key, title]) => ({ key, title }));
}

export function hasExitCriterion(key: string, criteria: PlanRow[] = []) {
  return criteria.some((row) => row.phase === "Exit" &&
    (row.id === key || "title:" + row.title === key));
}

export function validateScopeDetails(value: Scope, baseline: Scope | undefined, criteria: PlanRow[] = []): string | undefined {
  const exclusions = value.exclusions ?? [];
  const objectives = value.objectiveMeasures ?? [];
  const assumptions = value.assumptionReviews ?? [];
  const valid = (text: string) => !!text.trim() && new TextEncoder().encode(text).length <= 4096;
  if ([exclusions, objectives, assumptions].some((rows) => rows.length > 200))
    return "Each section accepts up to 200 entries.";
  if (exclusions.some((row) => !valid(row.item) || !valid(row.reason)))
    return "Every exclusion needs an item and a reason (up to 4,096 bytes each).";
  for (const row of objectives) {
    if (!valid(row.objective) || !valid(row.measure) || !valid(row.exitCriterion))
      return "Every measurable objective needs a measure and an exit criterion.";
    if (!hasExitCriterion(row.exitCriterion, criteria) &&
      !baseline?.objectiveMeasures?.some((old) => old.objective === row.objective &&
        old.measure === row.measure && old.exitCriterion === row.exitCriterion))
      return "Choose an existing exit criterion for the objective.";
  }
  if (assumptions.some((row) => !valid(row.assumption) ||
    !["Unchecked", "Verified", "Invalidated"].includes(row.status) ||
    new TextEncoder().encode(row.evidence ?? "").length > 4096))
    return "Every assumption needs a description and a valid status (up to 4,096 bytes per field).";
}
