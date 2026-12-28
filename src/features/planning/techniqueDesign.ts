import type { Attempt, Case } from "../../workspace";
import type { PlanRow } from "./sections";

export type TechniqueRule = {
  id: string;
  a: string;
  b: string;
  c: string;
  d: string;
};
export type TechniqueCase = {
  id: string;
  title: string;
  preconditions: string;
  steps: string;
  expected: string;
  gate?: "optional" | "mandatory" | "latency";
  testType?: "functional" | "performance";
};
export type TechniqueDesign = {
  min: string;
  max: string;
  step: string;
  validOutcome: string;
  invalidOutcome: string;
  rules: TechniqueRule[];
  drafts: TechniqueCase[];
  charter: string;
  minutes: string;
  elapsed: string;
  findings: string;
};

export const MAX_TECHNIQUE_BYTES = 4096;

export function emptyTechniqueDesign(): TechniqueDesign {
  return {
    min: "", max: "", step: "1", validOutcome: "Input is accepted", invalidOutcome: "Input is rejected",
    rules: [], drafts: [], charter: "", minutes: "", elapsed: "", findings: "",
  };
}

export function readTechniqueDesign(value?: string): TechniqueDesign | undefined {
  if (!value) return emptyTechniqueDesign();
  try {
    const raw: unknown = JSON.parse(value);
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return;
    const source = raw as Partial<TechniqueDesign>;
    const design = { ...emptyTechniqueDesign(), ...source };
    const isText = (v: unknown) => typeof v === "string";
    if (!Array.isArray(design.rules) || !Array.isArray(design.drafts)) return;
    for (const key of ["min", "max", "step", "validOutcome", "invalidOutcome", "charter", "minutes", "elapsed", "findings"] as const) {
      if (!isText(design[key])) return;
    }
    if (design.rules.some((r) => !r || ![r.id, r.a, r.b, r.c, r.d].every(isText))) return;
    if (design.drafts.some((r) => !r || ![r.id, r.title, r.preconditions, r.steps, r.expected].every(isText) ||
      (r.gate !== undefined && !["optional", "mandatory", "latency"].includes(r.gate)) ||
      (r.testType !== undefined && !["functional","performance"].includes(r.testType)))) return;
    if (new Set(design.rules.map(r => r.id)).size !== design.rules.length ||
        new Set(design.drafts.map(r => r.id)).size !== design.drafts.length) return;
    return design;
  } catch {
    return undefined;
  }
}

function candidate(title: string, steps: string, expected: string, preconditions = ""): Omit<TechniqueCase, "id"> {
  return { title, preconditions, steps, expected };
}

// Exact decimal arithmetic at the supplied precision avoids artifacts such as
// 0.3 - 0.1 appearing as 0.19999999999999998 in the generated case.
export function numericTechniqueCases(design: TechniqueDesign, equivalence = false): Omit<TechniqueCase, "id">[] {
  const values = [design.min, design.max, design.step].map(s => s.trim());
  if (values.some(s => !/^-?\d+(?:\.\d{1,8})?$/.test(s))) throw new Error("Enter numeric bounds and a positive step (up to 8 decimal places).");
  const precision = Math.max(...values.map(s => s.split(".")[1]?.length ?? 0));
  const factor = 10 ** precision;
  const [min, max, step] = values.map(s => Math.round(Number(s) * factor));
  if (![min, max, step, min - step, max + step, max - min].every(Number.isSafeInteger) || min > max || step <= 0) {
    throw new Error("Choose ordered bounds and a positive step within the safe numeric range.");
  }
  if (!design.validOutcome.trim() || !design.invalidOutcome.trim()) throw new Error("Describe valid and invalid expected outcomes.");
  const format = (n: number) => (n / factor).toFixed(precision).replace(/(\.\d*?[1-9])0+$|\.0+$/, "$1");
  const points = equivalence
    ? [min - step, min + Math.floor((max - min) / step / 2) * step, max + step]
    : [...new Set([min - step, min, min + step, max - step, max, max + step])].sort((a, b) => a - b);
  return points.map(n => {
    const valid = n >= min && n <= max;
    return candidate(
      (equivalence ? "Partition" : "Boundary") + " · " + format(n) + (valid ? " (valid)" : " (invalid)"),
      "Enter " + format(n) + " and submit.",
      valid ? design.validOutcome : design.invalidOutcome,
    );
  });
}

export function ruleTechniqueCases(technique: string, design: TechniqueDesign): Omit<TechniqueCase, "id">[] {
  if (!design.rules.length) throw new Error("Add at least one complete row.");
  return design.rules.map((row, i) => {
    const [a, b, c, d] = [row.a, row.b, row.c, row.d].map(s => s.trim());
    if (!a || !b || !c || (technique === "State transition testing" && !d)) throw new Error("Complete row " + (i + 1) + ".");
    if (technique === "State transition testing") {
      return candidate(a + " → " + c + " · " + b, "Trigger " + b + ".", "State becomes " + c + ". " + d, "Initial state: " + a);
    }
    if (technique === "Equivalence partitioning") {
      return candidate("Partition · " + a, "Enter representative value: " + b + ".", c);
    }
    return candidate("Decision rule · " + a, b, c, a);
  });
}

export function mergeTechniqueDrafts(existing: TechniqueCase[], drafts: Omit<TechniqueCase, "id">[]) {
  const next = [...existing];
  for (const draft of drafts) {
    if (!next.some(c => c.title === draft.title && c.preconditions === draft.preconditions && c.steps === draft.steps && c.expected === draft.expected)) {
      next.push({ ...draft, id: crypto.randomUUID() });
    }
  }
  return next;
}

export const techniqueCaseKey = (id: string) => "plan-technique:" + id;

export function techniqueProgress(row: PlanRow, cases: Case[], attempts: Attempt[], build?: string) {
  const design = readTechniqueDesign(row.techniqueDesign);
  const ids = new Set((design?.drafts ?? []).map(draft => techniqueCaseKey(draft.id)));
  const linked = cases.filter(test => String(test.req) === row.techniqueRequirement && ids.has(test.key));
  const latest = new Map(attempts.map(a => [a.case, a]));
  const executed = linked.filter(test => {
    const attempt = latest.get(test.id);
    return !test.needsRetest && !!attempt && (!build || attempt.build === build) && ["pass", "fail"].includes(attempt.status);
  }).length;
  const planned = design?.drafts.length ?? 0;
  const targetInput = Number(row.targetCount);
  const target = Number.isInteger(targetInput) && targetInput > 0 ? targetInput : planned;
  return { planned, linked: linked.length, executed, target };
}
