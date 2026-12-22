import { stages } from "../navigation";
import {
  riskStatuses,
  statuses,
  priorities,
  kinds,
  type Workspace,
} from "../workspace";
import {
  stageDocument,
  documentSections,
  type StageDocument,
} from "./stlcDocuments";

// Opt-in text is limited to short labels. A label may still identify a customer,
// so the owner should review the exact projection before publishing it.
function label(value: unknown): string {
  return typeof value === "string" &&
    /^[\p{L}\p{N} .(),-]{1,120}$/u.test(value) &&
    !/\b(password|secret|token|bearer|key|credential|passwd)\b|\S{32}|\w\.\w{2}/i.test(
      value,
    )
    ? value.trim()
    : "[redacted]";
}

const titled = new Set([
  "Requirements",
  "Test cases",
  "Defects",
  "Risk register",
  "Traceability",
]);
const enums = new Set<string>([
  ...riskStatuses,
  ...statuses,
  ...priorities,
  ...kinds,
  "mandatory",
  "optional",
  "latency",
  "Resolved",
  "Answered",
  "Not run",
  "pass",
  "fail",
  "skipped",
  "blocked",
  "unknown",
  "open",
  "triaged",
  "fixing",
  "ready-for-retest",
  "reopened",
  "closed",
  "Go",
  "No-go",
  "Conditional",
  "Include",
  "Exclude",
  "Entry",
  "Exit",
  "Pending",
  "Met",
  "Not met",
  "Waived",
  "Done",
  "In progress",
  "Unmapped",
]);
const category = new Set([
  "Status",
  "Priority",
  "Gate",
  "Severity",
  "Latest",
  "Kind",
  "Decision",
  "Phase",
]);
const metric = new Set([
  "Item",
  "Likelihood",
  "Impact",
  "Blocking",
  "Ready",
  "Signed",
  "Baseline approved",
  "Revision",
  "Requirements",
  "Mapped",
  "Cases",
  "Conclusive",
  "Passed",
  "Retries",
  "Samples",
]);
const identifier = new Set([
  "Requirement",
  "Case",
  "Cases",
  "Attempt",
  "Defect",
  "Risk",
  "Question",
  "Criterion",
  "RetryOf",
  "Retest",
]);
const reference =
  /^(?:(?:REQ|TC|A|DEF)-\d{1,16})(?: \/ (?:R|AC|Q)-\d{1,16}|(?:, TC-\d{1,16})*)$/;

export function cloudReports(
  workspace: Workspace,
  project: string,
  redacted = true,
): StageDocument[] {
  const generatedAt = new Date().toISOString();
  const source = { ...workspace, state: { ...workspace.state, catalog: {} } };
  return stages.map(({ name: stage }) => {
    const doc = stageDocument(
      source,
      project,
      stage,
      "outputs",
      redacted,
      generatedAt,
    );
    return {
      project: redacted ? "[redacted]" : label(project),
      stage,
      side: doc.side,
      revision: doc.revision,
      generatedAt,
      build: "",
      version: doc.version,
      redacted,
      sections: doc.sections.map(({ name, rows }) => {
        const safeRows = rows
          .map((row) => {
            const safe: typeof row = {};
            for (const [field, value] of Object.entries(row)) {
              if (field === "Title" && !redacted && titled.has(name))
                safe.Title = label(value);
              else if (
                metric.has(field) &&
                (typeof value === "boolean" || Number.isSafeInteger(value))
              )
                safe[field] = value;
              else if (
                typeof value === "string" &&
                ((category.has(field) && enums.has(value)) ||
                  (identifier.has(field) && reference.test(value)))
              )
                safe[field] = value;
            }
            return safe;
          })
          .filter((row) => Object.keys(row).length);
        return {
          name,
          rows:
            safeRows.length || !rows.length
              ? safeRows
              : [{ Count: rows.length }],
        };
      }),
    };
  });
}

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

// Cloud data is untrusted. Check the shape before rendering as React text.
export function isCloudReports(value: unknown): value is StageDocument[] {
  return (
    Array.isArray(value) &&
    value.length === stages.length &&
    value.every((doc: unknown, index) => {
      const stage = stages[index].name;
      const names = documentSections(stage, "outputs");
      return (
        record(doc) &&
        doc.stage === stage &&
        doc.side === "outputs" &&
        typeof doc.redacted === "boolean" &&
        typeof doc.project === "string" &&
        typeof doc.build === "string" &&
        typeof doc.generatedAt === "string" &&
        Number.isSafeInteger(doc.revision) &&
        (doc.version === undefined || Number.isSafeInteger(doc.version)) &&
        Array.isArray(doc.sections) &&
        doc.sections.length === names.length &&
        doc.sections.every(
          (section: unknown, i) =>
            record(section) &&
            section.name === names[i] &&
            Array.isArray(section.rows) &&
            section.rows.every(
              (row: unknown) =>
                record(row) &&
                Object.values(row).every(
                  (cell) =>
                    typeof cell === "string" ||
                    typeof cell === "boolean" ||
                    Number.isFinite(cell),
                ),
            ),
        )
      );
    })
  );
}
