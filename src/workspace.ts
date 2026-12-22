import { hosted, hostCall } from "./hosted";
import { invoke } from "@tauri-apps/api/core";
export type EventRow = {
  id: number;
  at: string;
  op: string;
  role: string;
  detail: string;
};
export type Case = {
  id: number;
  title: string;
  req: number;
  expected: string;
  gate: string;
  key: string;
};
export type Attempt = {
  id: number;
  case: number;
  status: string;
  evidence: string;
  attachments?: string[];
  samples: number[];
  k6?: {
    requests: number;
    p95Ms: number;
    failureRate: number;
    thresholdsPassed: boolean;
  };
  at: string;
  source: string;
  category?: string;
  retryOf?: number;
};
export const kinds = [
  "Functional",
  "Non-Functional",
  "Business Rule",
  "Constraint",
  "Interface",
] as const;
export const priorities = ["Critical", "High", "Medium", "Low"] as const;
export const statuses = [
  "Draft",
  "In Review",
  "Approved",
  "Rejected",
  "Deferred",
] as const;

export type RequirementFields = {
  title: string;
  description: string;
  kind: (typeof kinds)[number];
  priority: (typeof priorities)[number];
  module: string;
  category: string;
  feature: string;
  sourceType: string;
  tags: string[];
  dependencies: number[];
  source: string;
  assignee: string;
  status: (typeof statuses)[number];
  attachments: string[];
};
export type Criterion = {
  id: number;
  format: "Text" | "Gherkin";
  text: string;
  given: string;
  when: string;
  then: string;
};
export const riskCategories = [
  "Functional",
  "Security",
  "Performance",
  "Data",
  "Integration",
  "Usability",
  "Other",
] as const;
export const riskStatuses = [
  "Open",
  "Mitigating",
  "Mitigated",
  "Accepted",
  "Closed",
] as const;
export type Risk = {
  id: number;
  title: string;
  description: string;
  category: (typeof riskCategories)[number];
  likelihood: number;
  impact: number;
  mitigation: string;
  status: (typeof riskStatuses)[number];
};
export type CheckKey =
  | "clarity"
  | "observable"
  | "measurable"
  | "data"
  | "environment"
  | "repeatable";
export type Assessment = {
  checks: Partial<Record<CheckKey, "Pass" | "Blocked" | "NA">>;
  notes: string;
};
export const clarificationStatuses = ["Open", "Answered", "Resolved"] as const;
export type Clarification = {
  id: number;
  question: string;
  context: string;
  answer: string;
  reference: string;
  status: (typeof clarificationStatuses)[number];
  blocking: boolean;
  createdAt?: string;
  updatedAt?: string;
};
export type Requirement = RequirementFields & {
  clarifications?: Clarification[];
  testability?: Assessment;
  risks?: Risk[];
  criteria?: Criterion[];
  id: number;
  acceptance?: string;
  risk?: string;
  questions?: string;
  archived?: boolean;
  createdAt?: string;
  updatedAt?: string;
  history?: {
    at: string;
    actor: string;
    version: number;
    changes: Record<string, string>;
  }[];
};
export type Scope = {
  plan: string;
  build: string;
  objectives: string;
  included: string;
  excluded: string;
  assumptions: string;
  requirements: number[];
};
export type Workspace = {
  state: {
    version?: number;
    catalog?: Record<string, Record<string, string>[]>;
    invalidated?: string;
    approvedAt?: string;
    revision: number;
    scope?: Omit<Scope, "plan" | "build">;
    planning?: import("./features/planning/sections").Planning;
    plan: string;
    build: string;
    quality: Record<string, string>;
    approved: boolean;
    ready: boolean;
    decision: string;
    signoff: string;
    requirements: Requirement[];
    cases: Case[];
    attempts: Attempt[];
    defects: {
      attachments?: string[];
      reproduction?: string;
      id: number;
      case: number;
      attempt: number;
      createdAt?: string;
      status: string;
      title: string;
      revision?: number;
      retest?: number;
      owner?: string;
      severity?: string;
    }[];
    waivers: {
      case: number;
      attempt: number;
      expires: string;
      reason: string;
    }[];
    metrics: {
      mapped: number;
      total: number;
      planned: number;
      conclusive: number;
      passes: number;
      retries: number;
    };
  };
  history: EventRow[];
  snapshots: EventRow[];
  draft: string;
  quality: string[];
};
export type Session = {
  role: string;
  username?: string;
  token: string;
  guest?: boolean;
  passkey?: boolean;
  name?: string;
};
export type Payload = Record<string, unknown>;
export function call<T>(
  project: string,
  token: string,
  op: string,
  data: Payload = {},
) {
  if (hosted) return hostCall<T>(token, op, data);
  return invoke<T>("workspace", { project, token, op, data });
}
export type Project = string;
export const time = (iso: string) =>
  new Date(iso).toISOString().slice(0, 19).replace("T", " ") + " UTC";
