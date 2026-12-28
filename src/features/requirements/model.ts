import type { StageProps } from "../stage";
import type { Planning, PlanSection, PlanRow } from "../planning/sections";
import type { TraceData } from "./trace";
import {
  priorities,
  type Requirement,
  type Case,
  type Workspace,
  type Payload,
  type Scope,
  type Criterion,
  type Clarification,
  type Assessment,
  type Risk,
  type RequirementFields,
} from "../../workspace";

export const code = (id: number) => "REQ-" + String(id).padStart(3, "0");
export const dateLabel = (value?: string) =>
  value
    ? new Date(value).toLocaleDateString(undefined, {
        day: "numeric",
        month: "short",
        year: "numeric",
      })
    : "—";
export const fileName = (key: string) => key.replace(/^[0-9a-f]{32}-/, "");
export function fields(r?: Requirement): RequirementFields {
  return {
    title: r?.title ?? "",
    description: r?.description ?? "",
    module: r?.module ?? "",
    category: r?.category ?? "",
    feature: r?.feature ?? "",
    sourceType: r?.sourceType ?? "",
    tags: r?.tags ?? [],
    dependencies: r?.dependencies ?? [],
    kind: r?.kind ?? "Functional",
    priority: r?.priority ?? "Medium",
    source: r?.source ?? "",
    assignee: r?.assignee ?? "",
    status: r?.status ?? "Draft",
    attachments: r?.attachments ?? [],
  };
}
export function validate(draft: RequirementFields) {
  if (!draft.title.trim()) return "Enter a title to save.";
  const bytes = new TextEncoder();
  if (draft.tags.some((tag) => bytes.encode(tag).length > 128))
    return "Each tag must fit in 128 bytes.";
  if (bytes.encode(JSON.stringify(draft.tags)).length > 4096)
    return "Tags exceed 4,096 bytes.";
  for (const [key, value] of Object.entries(draft)) {
    if (typeof value === "string" && bytes.encode(value).length > 4096)
      return "The " + key + " field exceeds 4,096 bytes.";
  }
  return "";
}
export type SortKey =
  | "id"
  | "title"
  | "kind"
  | "priority"
  | "status"
  | "module"
  | "feature"
  | "updatedAt";
export function compare(a: Requirement, b: Requirement, key: SortKey) {
  if (key === "id") return a.id - b.id;
  if (key === "priority")
    return priorities.indexOf(a.priority) - priorities.indexOf(b.priority);
  if (key === "updatedAt")
    return (
      (Date.parse(a.updatedAt ?? "") || 0) -
      (Date.parse(b.updatedAt ?? "") || 0)
    );
  return (a[key] ?? "").localeCompare(b[key] ?? "", undefined, {
    numeric: true,
    sensitivity: "base",
  });
}
export type RecordSet = TraceData & {
  workspace: Workspace;
  readAt?: number;
  version?: number;
  planning?: Planning;
  quality?: Record<string, string>;
  scope?: Scope;
  locked: boolean;
};
export type BulkChange = Partial<
  Pick<Requirement, "priority" | "status" | "archived" | "assignee" | "module" | "feature">
> & { addTag?: string; removeTag?: string };
export type AnalysisPatch =
  | { comment: string }
  | { criteria: Criterion[] }
  | { risks: Risk[] }
  | { testability: Assessment }
  | { clarifications: Clarification[] }
  | { clarificationReply: { questionId: number; text: string } }
  | { clarifyBlocker: true }
  | { promoteClarification: number };
export type Store = {
  accounts?: Store["file"];
  images?: StageProps["images"];
  runner?: StageProps["runner"];
  role: string;
  command: (op: string, data?: Payload) => Promise<string>;
  savePlanning: (section: PlanSection, rows: PlanRow[]) => Promise<void>;
  saveScope: (scope: Scope) => Promise<void>;
  read: () => Promise<RecordSet>;
  addCase: (test: Omit<Case, "id"> & { criterionId?: number; preconditions?: string; steps?: string }) => Promise<void>;
  loadCoverageTrend?: StageProps["loadCoverageTrend"];
  loadPrevious?: () => Promise<import("./trace").TraceSnapshot | null>;
  save: (draft: RequirementFields, id?: number) => Promise<number>;
  updateAnalysis: (id: number, patch: AnalysisPatch) => Promise<void>;
  bulk: (ids: number[], change: BulkChange) => Promise<void>;
  importRows?: (items: import("./importReview").ImportRow[]) => Promise<void>;
  file?: <T>(op: string, data?: Record<string, unknown>) => Promise<T | null>;
};
