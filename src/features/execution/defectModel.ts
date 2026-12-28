import type { Attempt, Case, Workspace } from "../../workspace";
import { stepLines } from "../repository/steps";

export type Defect = Workspace["state"]["defects"][number];
export const defectId = (id: number) => `DEF-${String(id).padStart(3, "0")}`;

export function latestFailures(attempts: Attempt[]) {
  const latest = new Map<string, Attempt>();
  for (const attempt of attempts) {
    const key = JSON.stringify([attempt.case, attempt.datasetId, attempt.environment?.id, attempt.deviceId]);
    latest.set(key, attempt);
  }
  return [...latest.values()].filter(attempt => attempt.status === "fail").sort((a, b) => b.id - a.id);
}

function truncateUtf8(text: string, limit: number) {
  const encoder = new TextEncoder();
  let size = 0;
  let end = 0;
  for (const character of text) {
    size += encoder.encode(character).length;
    if (size > limit) break;
    end += character.length;
  }
  return text.slice(0, end);
}

export function failureDraft(attempt: Attempt, test?: Case) {
  const failed = attempt.steps?.find(step => step.status === "fail");
  const historical = attempt.caseVersion !== undefined && attempt.caseVersion !== (test?.version ?? 1);
  const snapshot = historical ? test?.history?.find(row => row.version === attempt.caseVersion)?.snapshot : undefined;
  const stored = historical ? snapshot?.steps : test?.steps;
  const procedure = typeof stored === "string" ? stepLines(stored).filter(step => step.trim()) : [];
  const expected = historical ? snapshot?.stepExpected : test?.stepExpected;
  const action = failed ? procedure[failed.index] : undefined;
  const expectation = failed && Array.isArray(expected) ? expected[failed.index] : undefined;
  const title = failed ? `${test?.title ?? `Case ${attempt.case}`} · Step ${failed.index + 1} failed` : `${test?.title ?? `Case ${attempt.case}`} failed`;
  const description = [
    failed && `Failed at step ${failed.index + 1}${action ? ` · ${action}` : ""}`,
    typeof expectation === "string" && expectation.trim() && `Expected · ${expectation}`,
    failed?.note && `Step result · ${failed.note}`,
    attempt.evidence && `Actual result · ${attempt.evidence}`,
  ].filter(Boolean).join("\n");
  return { title: truncateUtf8(title, 4096), reproduction: truncateUtf8(description, 4096) };
}

const words = (value: string) => new Set(value.toLocaleLowerCase().match(/[\p{L}\p{N}]{3,}/gu) ?? []);

export function similarDefects(query: string, defects: Defect[]) {
  const terms = words(query);
  return defects.flatMap(defect => {
    if (defect.status === "closed") return [];
    const candidates = words(defect.title);
    const overlap = [...terms].filter(term => candidates.has(term)).length;
    const similarity = overlap / (terms.size + candidates.size - overlap);
    return (overlap >= 2 && similarity >= 0.5) || defect.title.trim().toLocaleLowerCase() === query.trim().toLocaleLowerCase()
      ? [{ defect, similarity: similarity || 1 }]
      : [];
  }).sort((a, b) => b.similarity - a.similarity).slice(0, 3).map(row => row.defect);
}

export function defectAge(defect: Defect, now = Date.now()) {
  const created = Date.parse(defect.createdAt ?? "");
  if (!Number.isFinite(created)) return null;
  const closed = defect.status === "closed" ? [...(defect.history ?? [])].reverse().find(event => event.status === "closed")?.at : undefined;
  if (defect.status === "closed" && !closed) return null;
  const end = closed ? Date.parse(closed) : now;
  return Number.isFinite(end) ? Math.max(0, Math.floor((end - created) / 86_400_000)) : null;
}

export function draftDescription(defect: Defect, caseLabel: (id: number) => string) {
  return [
    `Probem defect ${defectId(defect.id)}`,
    `Test cases: ${[defect.case, ...(defect.caseIds ?? [])].map(caseLabel).join(", ")}`,
    `Original result: A${defect.attempt}`,
    defect.severity && `Severity: ${defect.severity}`,
    defect.priority && `Priority: ${defect.priority}`,
    defect.owner && `Owner: ${defect.owner}`,
    defect.reproduction && `\nSteps to reproduce\n${defect.reproduction}`,
    defect.workaround && `\nWorkaround\n${defect.workaround}`,
    defect.knownIssue && "Known issue for release",
    defect.foundInProduction && "Found in production",
  ].filter(Boolean).join("\n");
}
