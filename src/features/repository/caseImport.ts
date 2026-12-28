import type { Case, Payload, Requirement } from "../../workspace";

export const caseImportLimit = 200;
const limit = 4 * 1024 * 1024;

export function parseCaseCsv(text: string) {
  if (new TextEncoder().encode(text).length > limit) throw new Error("CSV must be 4 MiB or smaller.");
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  let closed = false;
  const source = text.replace(/^\uFEFF/, "");
  const cell = () => {
    row.push(field);
    if (row.length > 64) throw new Error("CSV supports up to 64 columns.");
    field = "";
    closed = false;
  };
  const line = () => {
    cell();
    if (row.some((value) => value.trim())) rows.push(row);
    if (rows.length > caseImportLimit + 1) throw new Error("Import up to " + caseImportLimit + " test cases at a time.");
    row = [];
  };
  for (let i = 0; i < source.length; i++) {
    const character = source[i];
    if (quoted) {
      if (character !== '"') field += character;
      else if (source[i + 1] === '"') {
        field += '"';
        i++;
      } else {
        quoted = false;
        closed = true;
      }
    } else if (character === ",") cell();
    else if (character === "\n" || character === "\r") {
      line();
      if (character === "\r" && source[i + 1] === "\n") i++;
    } else if (character === '"' && !field && !closed) quoted = true;
    else if (closed || character === '"') throw new Error("Invalid CSV quotes. Enclose cells containing commas or line breaks in double quotes.");
    else field += character;
  }
  if (quoted) throw new Error("The last quoted CSV cell is incomplete.");
  if (row.length || field || closed) line();
  return rows;
}

export const requiredColumns = ["title", "requirement", "steps", "expected"];
const optionalColumns = ["id", "mapping_key", "release_role", "test_type", "acceptance_criteria", "preconditions",
  "step_expected", "priority", "tags", "owner", "estimate_minutes"];

type ExistingCase = Case & {
  testType?: string;
  steps?: string;
  preconditions?: string;
  stepExpected?: string[];
  priority?: string;
  tags?: string[];
  owner?: string;
  estimateMinutes?: number;
  criterionIds?: number[];
};

function positiveId(value: string, prefix: RegExp) {
  const id = value.replace(prefix, "");
  return /^0*[1-9]\d*$/.test(id) && Number.isSafeInteger(Number(id)) ? Number(id) : undefined;
}

export type CaseImportRow = { number: number; title: string; action: "Create" | "Update" | "Skip"; error?: string; payload?: Payload };

export function reviewCaseImport(cells: string[][], cases: ExistingCase[], requirements: Requirement[]): CaseImportRow[] {
  if (cells.length < 2) throw new Error("The file contains no test case rows.");
  if (cells.length > caseImportLimit + 1) throw new Error("Import up to " + caseImportLimit + " test cases at a time.");
  const columns = cells[0].map((name) => name.replace(/^\uFEFF/, "").trim().toLowerCase().replace(/[ -]+/g, "_"));
  if (new Set(columns.filter(Boolean)).size !== columns.filter(Boolean).length) throw new Error("Column names must be unique.");
  const fields = new Set([...requiredColumns, ...optionalColumns]);
  const unknown = columns.filter((name) => name && !fields.has(name));
  if (unknown.length) throw new Error("Unknown columns: " + unknown.join(", "));
  if (!columns.includes("title")) throw new Error("Add a title column. New cases also require requirement, steps and expected.");
  const current = new Map(cases.map((test) => [test.id, test]));
  const keys = new Set(cases.map((test) => test.key));
  const active = new Map(requirements.filter((requirement) => !requirement.archived).map((requirement) => [requirement.id, requirement]));
  const read = cells.slice(1).map((row) => Object.fromEntries(columns.map((column, index) => [column, row[index]?.trim() ?? ""])));
  const idCounts = new Map<number, number>();
  const keyCounts = new Map<string, number>();
  for (const row of read) {
    const id = positiveId(row.id ?? "", /^TC-/i);
    if (id) idCounts.set(id, (idCounts.get(id) ?? 0) + 1);
    if (!row.id && row.mapping_key) keyCounts.set(row.mapping_key, (keyCounts.get(row.mapping_key) ?? 0) + 1);
  }
  return read.flatMap((row, index) => {
    if (!Object.values(row).some(Boolean)) return [];
    const title = row.title || "Untitled test case";
    const number = index + 2;
    const skip = (error: string): CaseImportRow => ({ number, title, action: "Skip", error });
    const updateId = positiveId(row.id ?? "", /^TC-/i);
    const old = updateId === undefined ? undefined : current.get(updateId);
    if (row.id && !old) return [skip("Unknown test case ID")];
    if (updateId && idCounts.get(updateId)! > 1) return [skip("Duplicate test case ID")];
    if (row.mapping_key && (old ? old.key !== row.mapping_key : keys.has(row.mapping_key) || keyCounts.get(row.mapping_key)! > 1))
      return [skip(old ? "Mapping key cannot be changed" : "Duplicate mapping key")];
    const req = row.requirement ? positiveId(row.requirement, /^REQ-/i) : old?.req;
    const requirement = req === undefined ? undefined : active.get(req);
    if (!requirement || (old && req !== old.req)) return [skip("Choose the existing active requirement")];
    const gate = row.release_role?.toLowerCase() || (old?.gate === "latency" ? "mandatory" : old?.gate) || "optional";
    const testType = row.test_type?.toLowerCase() || old?.testType || (old?.gate === "latency" ? "performance" : "functional");
    if (!["mandatory", "optional"].includes(gate) || !["functional", "performance"].includes(testType)) return [skip("Invalid release role or test type")];
    const criterionCells = (row.acceptance_criteria ?? "").split(/[;,]/).map((value) => value.trim()).filter(Boolean);
    const criterionIds = criterionCells.map((value) => positiveId(value, /^AC-/i));
    if (criterionIds.some((id) => id === undefined || !requirement.criteria?.some((criterion) => criterion.id === id)) || new Set(criterionIds).size !== criterionIds.length)
      return [skip("Acceptance criteria must be unique and belong to the selected requirement")];
    const steps = row.steps?.replace(/\r\n?/g, "\n").split("\n").map((step) => step.trim()).filter(Boolean).join("\n");
    if (!row.title || (!old && (!steps || !row.expected))) return [skip("Title, steps and expected result are required for a new test case")];
    const stepExpected = row.step_expected?.replace(/\r\n?/g, "\n").split("\n").map((value) => value.trim());
    if (stepExpected && stepExpected.length !== (steps ?? old?.steps ?? "").split("\n").filter(Boolean).length)
      return [skip("Provide one expected-result line for each step")];
    const priority = row.priority?.trim();
    if (priority && !["Critical", "High", "Medium", "Low"].includes(priority)) return [skip("Invalid priority")];
    const estimate = row.estimate_minutes ? Number(row.estimate_minutes) : undefined;
    if (estimate !== undefined && (!Number.isSafeInteger(estimate) || estimate < 0 || estimate > 100000)) return [skip("Estimate must be a whole number from 0 to 100000")];
    if (Object.values(row).some((value) => new TextEncoder().encode(value).length > 4096) || (steps?.split("\n").length ?? 0) > 100)
      return [skip("A field exceeds 4,096 bytes or the case has more than 100 steps")];
    const tags = Array.from(new Set(row.tags?.split(/[;,]/).map((tag) => tag.trim()).filter(Boolean) ?? []));
    if (tags.length > 50 || tags.some((tag) => new TextEncoder().encode(tag).length > 128)) return [skip("Use up to 50 tags of 128 bytes each")];
    const payload: Payload = {
      title,
      ...(old ? { id: old.id } : { req, key: row.mapping_key || crypto.randomUUID(), review: "Draft" }),
      ...(row.release_role || !old ? { gate } : {}),
      ...(row.test_type || !old ? { testType } : {}),
      ...(row.acceptance_criteria ? { criterionIds } : {}),
      ...(steps ? { steps, stepExpected: stepExpected ?? steps.split("\n").map(() => "") } : stepExpected ? { stepExpected } : {}),
      ...(row.expected ? { expected: row.expected } : {}),
      ...(row.preconditions ? { preconditions: row.preconditions } : {}),
      ...(priority ? { priority } : {}),
      ...(row.tags ? { tags } : {}),
      ...(row.owner ? { owner: row.owner } : {}),
      ...(estimate !== undefined ? { estimateMinutes: estimate } : {}),
    };
    return [{ number, title, action: old ? "Update" : "Create", payload }];
  });
}
