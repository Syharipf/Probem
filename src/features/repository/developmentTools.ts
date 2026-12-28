import type { Attempt, Case, Criterion, Requirement } from "../../workspace";
import { splitRefs, type Row } from "./catalog";

const priorityOrder = ["Critical", "High", "Medium", "Low"];

export function regressionCases(cases: Case[], requirements: Requirement[], attempts: Attempt[]) {
  const latest = new Map<number, string>();
  for (const attempt of attempts) latest.set(attempt.case, attempt.at);
  const changes = new Map(requirements.map((requirement) => [
    requirement.id,
    (requirement.history ?? []).slice(1).reverse().find((entry) =>
      Object.keys(entry.changes).some((key) =>
        !["status", "comments", "clarifications", "testability", "risks", "archived"].includes(key)))?.at,
  ] as const));
  return cases.filter((test) => {
    const changed = changes.get(test.req);
    return test.needsRetest || (changed && changed > (latest.get(test.id) ?? ""));
  });
}

export function suiteCases(row: Row, cases: Case[], regression: Case[]) {
  const tags = splitRefs(row.filterTags).map((tag) => tag.toLowerCase());
  if (!tags.length && row.changedOnly !== "true") {
    const byId = new Map(cases.map((row) => [String(row.id), row]));
    return splitRefs(row.cases).flatMap((id) => byId.get(id) ?? []);
  }
  const source = row.changedOnly === "true" ? regression : cases;
  const rank = (priority?: string) => {
    const index = priorityOrder.indexOf(priority ?? "");
    return index === -1 ? priorityOrder.length : index;
  };
  return source.filter((test) =>
    tags.every((tag) => test.tags?.some((value) => value.toLowerCase() === tag)))
    .sort((left, right) =>
      (row.orderBy === "Priority" ? rank(left.priority) - rank(right.priority)
        : row.orderBy === "Estimate" ? (left.estimateMinutes ?? Infinity) - (right.estimateMinutes ?? Infinity)
        : 0) || left.id - right.id);
}

export function durationLabel(cases: Case[]) {
  const sum = cases.reduce((total, test) => total + (test.estimateMinutes ?? 0), 0);
  const missing = cases.filter((test) => test.estimateMinutes === undefined).length;
  return sum.toLocaleString(undefined, { maximumFractionDigits: 2 }) +
    " min estimated" + (missing ? " · " + missing + " without estimate" : "");
}

export type ScenarioTestDraft = { id: string; title: string; steps: string; expected: string; preconditions: string };

export function scenarioTests(title: string, criterion: Criterion): ScenarioTestDraft[] {
  const examples = criterion.examples ?? [];
  const headers = examples[0] ?? [];
  const tested = examples.length > 1 ? examples.slice(1) : [[]];
  return tested.map((row, index) => {
    function fill(text?: string) {
      return (text || "").replace(/<([^<>]+)>/g, (placeholder, parameter: string) => {
        const column = headers.indexOf(parameter);
        return column >= 0 && row[column] !== undefined ? row[column] : placeholder;
      });
    }
    return {
      id: crypto.randomUUID(),
      title: tested.length > 1 ? title + " · Example " + (index + 1) : title,
      steps: fill(criterion.when),
      expected: fill(criterion.format === "Gherkin" ? criterion.then : criterion.text),
      preconditions: fill(criterion.given),
    };
  });
}
