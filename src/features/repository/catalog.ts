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
export const scenarioFlows = ["Positive", "Negative", "Alternative"];
export const suiteOrders = ["Case ID", "Priority", "Estimate"];
export const splitRefs = (value?: string) => value?.split(",").map((part) => part.trim()).filter(Boolean) ?? [];
export const validEnvNames = (value?: string) => splitRefs(value).every((name) => /^[A-Za-z_][A-Za-z0-9_]{0,127}$/.test(name));
export function datasetWarnings(row: Row) {
  const value = [row.title, row.value, row.reference, row.notes].filter(Boolean).join("\n");
  const assignments = value.split(/\r?\n/).some((line) => {
    const match = line.match(/^\s*[-*]?\s*["']?(?:password|passwd|pwd|secret|token|api[ _.-]?key|client[ _.-]?secret)["']?\s*[:=]\s*(.+)/i);
    if (!match) return false;
    const assignment = match[1].trim().replace(/^["']|["']$/g, "");
    return !/^(?:\$\{[A-Za-z_]\w*\}|\$[A-Za-z_]\w*|(?:process\.)?env\.[A-Za-z_]\w*|\[redacted\]|<redacted>)$/i.test(assignment);
  });
  const email = (value.match(/[\w.+-]+@([\w.-]+\.[a-z]{2,})/gi) ?? [])
    .some((address) => !/@(?:example\.(?:com|org|net)|[\w.-]+\.(?:example|test|invalid))$/i.test(address));
  const identity = /(?:^|[^\d])\d{16}(?:$|[^\d])/.test(value);
  const phone = /(?:\+62|\b08)[\d .-]{8,14}\d\b/.test(value);
  return { assignments, possiblePii: email || identity || phone };
}
export function validateEntry(spec: Schema, row: Row, creating: boolean) {
  if (!row.title?.trim() || !row.notes?.trim())
    return "Enter a title and " + spec.notes.toLowerCase() + ".";
  if (Object.values(row).some((v) => new TextEncoder().encode(v).length > 4096))
    return "Each field is limited to 4096 UTF-8 bytes.";
  if (spec.section === "suites" && !splitRefs(row.cases).length && !splitRefs(row.filterTags).length && row.changedOnly !== "true")
    return "Select test cases or enter a dynamic filter.";
  if (spec.section === "datasets") {
    if (!validEnvNames(row.secretEnv))
      return "Enter environment variable names only, separated by commas.";
    if (datasetWarnings(row).assignments)
      return "Replace the secret value with an environment variable reference.";
  }
  if (["endpoints", "variables"].includes(spec.section) && !row.value?.trim())
    return spec.value + " is required.";
  if (
    spec.section === "caseDetails" &&
    creating &&
    (!row.req || !row.expected?.trim())
  )
    return "Select a requirement and enter the expected result.";
}
