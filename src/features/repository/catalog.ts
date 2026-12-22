import catalog from "./schema.json";
export type Row = Record<string, string>;
type Schema = {
  section: string;
  noun: string;
  title: string;
  notes: string;
  value?: string;
  reference?: string;
  statuses?: string[];
  description: string;
  environment?: boolean;
  cases?: boolean;
};
export const schemas: Record<string, Schema> = catalog;
export function validateEntry(spec: Schema, row: Row, creating: boolean) {
  if (!row.title?.trim() || !row.notes?.trim())
    return "Enter a title and " + spec.notes.toLowerCase() + ".";
  if (Object.values(row).some((v) => new TextEncoder().encode(v).length > 4096))
    return "Each field is limited to 4096 UTF-8 bytes.";
  if (spec.section === "suites" && !row.cases)
    return "Select at least one test case.";
  if (["endpoints", "variables"].includes(spec.section) && !row.value?.trim())
    return spec.value + " is required.";
  if (
    spec.section === "caseDetails" &&
    creating &&
    (!row.req || !row.expected?.trim())
  )
    return "Select a requirement and enter the expected result.";
}
