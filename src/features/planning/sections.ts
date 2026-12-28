import schema from "./schema.json";

export type PlanRow = Record<string, string>;
export type PlanSection = keyof typeof schema;
export type Planning = Partial<Record<PlanSection, PlanRow[]>>;
export type Field = {
  key: string;
  label: string;
  hint?: string;
  optional?: boolean;
  options?: string[];
  requiredWhen?: { key: string; values: string[] };
  maxBytes?: number;
  kind?: "date" | "notes" | "hours" | "nonnegative" | "cases" | "requirements" | "types" | "dependencies" | "environments";
};
type Section = {
  title: string;
  noun: string;
  description: string;
  fields: Field[];
};
export const sections = schema as Record<PlanSection, Section>;
export const characteristics = schema.quality.fields.find((f) => f.key === "title")!.options!;

export function sectionFor(view?: string) {
  return (Object.keys(sections) as PlanSection[]).find(
    (k) => sections[k].title === view,
  );
}
export function required(f: Field, row: PlanRow) {
  const condition = f.requiredWhen;
  return !f.optional || !!condition?.values.includes(row[condition.key]);
}
export function validateRow(section: PlanSection, row: PlanRow, initial?: PlanRow) {
  for (const f of sections[section].fields) {
    if (f.key === "measure" && row.decision === "Exclude") continue;
    const value = row[f.key] ?? "";
    if (required(f, row) && !value.trim()) return f.label + " is required.";
    if (!value) continue;
    if (f.options?.length && !f.options.includes(value) &&
        !((section === "types" || section === "techniques") && initial?.[f.key] === value))
      return "Select a valid " + f.label + ".";
    const max = f.maxBytes ?? 4096;
    if (new TextEncoder().encode(value).length > max)
      return f.label + " exceeds " + max + " bytes.";
    if (
      f.kind === "hours" &&
      (!/^\d+(\.\d+)?$/.test(value) ||
        !(Number(value) > 0 && Number(value) <= 100000))
    )
      return f.label + " must be positive and at most 100000.";
    if (f.kind === "nonnegative" && (!/^\d+(\.\d+)?$/.test(value) || Number(value) > 100000))
      return f.label + " must be between 0 and 100000.";
    if (
      f.kind === "date" &&
      (!/^\d{4}-\d\d-\d\d$/.test(value) ||
        value.startsWith("0000") ||
        isNaN(Date.parse(value)) ||
        new Date(value).toISOString().slice(0, 10) !== value)
    )
      return "Enter a valid calendar date.";
  }
  if (row.due && row.start && row.due < row.start)
    return "Due date cannot precede the start date.";
  if (section === "schedule" && initial && (row.start !== initial.start || row.due !== initial.due) && !row.shiftReason?.trim())
    return "Explain the reason for moving the milestone.";
  if ([row.targetCount,row.caseCount].some(value=>value && !/^\d+$/.test(value)))
    return "Test case counts must be whole numbers.";
  if ((section === "criteria" || section === "quality") && row.metric && row.metric !== "Manual") {
    const maximum = row.metric === "Build readiness" ? 1 : row.metric.includes("(%)") ? 100 : 100000;
    if (!row.threshold?.trim() || Number(row.threshold) > maximum ||
        (["Open critical defects","Build readiness"].includes(row.metric) && !Number.isInteger(Number(row.threshold))))
      return "Enter a valid measurement threshold.";
  }
  if (section === "criteria" && row.status === "Waived" &&
      (!row.waiverReason?.trim() || !row.waiverBy?.trim() || !row.waiverUntil ||
       row.waiverUntil < new Date().toISOString().slice(0,10)))
    return "Record the waiver reason, approver and expiry.";
}
