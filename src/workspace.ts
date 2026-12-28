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
  needsRetest?: boolean;
  id: number;
  title: string;
  req: number;
  expected: string;
  gate: string;
  key: string;
  testType?: "functional" | "performance";
  review?: "Draft" | "In review" | "Ready";
  version?: number;
  steps?: string;
  preconditions?: string;
  stepExpected?: string[];
  owner?: string;
  priority?: string;
  tags?: string[];
  estimateMinutes?: number;
  datasetIds?: string[];
  sharedStepIds?: string[];
  history?: { version: number; at: string; summary: string; snapshot?: Record<string,unknown> }[];
};
export type Attempt = {
  build?: string;
  caseVersion?: number;
  datasetId?: string;
  durationMs?: number;
  runId?: string;
  steps?: import("./features/execution/runResults").RunStep[];
  outcomeReason?: string;
  environment?: { id?: string; title?: string; name?: string; build?: string; tier?: string; device?: { title?: string; name?: string; id?: string } };
  deviceId?: string;
  importReceipt?: string;
  reportJob?: number;
  corrections?: { at: string; actor: string; reason: string; text: string; triage?: string; quarantine?: boolean }[];
  lighthouseAccessibility?: number;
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
  caseIds?: number[];
  examples?: string[][];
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
  "Pending approval",
  "Accepted",
  "Closed",
] as const;
export type Risk = {
  acceptance?: { by: string; at: string; reason: string; until: string; approvals?: { actor: string; role: string; at: string; note: string }[] };
  scoreHistory?: { revision: number; build: string; at: string; score: number; residual?: number }[];
  defectId?: number;
  residualLikelihood?: number;
  residualImpact?: number;
  caseIds?: number[];
  owner?: string;
  dueDate?: string;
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
  owner?: string;
  dueDate?: string;
  checks: Partial<Record<CheckKey, "Pass" | "Blocked" | "NA">>;
  notes: string;
};
export const clarificationStatuses = ["Open", "Answered", "Resolved"] as const;
export type Clarification = {
  requirementIds?: number[];
  decidedBy?: string;
  resolvedAt?: string;
  assignee?: string;
  dueDate?: string;
  replies?: { text: string; at: string; actor: string }[];
  criterionId?: number;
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
  comments?: { actor: string; at: string; text: string }[];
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
  exclusions?: { item: string; reason: string }[];
  objectiveMeasures?: { objective: string; measure: string; exitCriterion: string }[];
  assumptionReviews?: { assumption: string; status: "Unchecked" | "Verified" | "Invalidated"; evidence?: string }[];
};
export type Workspace = {
  state: {
    version?: number;
    catalog?: Record<string, Record<string, string>[]>;
    testRuns?: import("./features/execution/runResults").TestRun[];
    httpRequests?: Record<number, { endpointId: string; method: string; expected: number; maxMs: number | null }>;
    environmentChecks?: { kind:string; id:string; status:string; detail?:string; at:string; value?:string; environmentId?:string; stale?:boolean }[];
    readinessHistory?: { at:string; actor:string; action:string; reason:string; build?:string }[];
    readinessOverride?: { expires:string; reason:string; actor:string; build:string; revision:number };
    closure?: import("./features/closure/closureModel").ClosureState;
    closureChecks?: import("./features/closure/closureModel").ClosureCheck[];
    activeSignatures?: { at: string; actor: string }[];
    activeClosureApprovals?: import("./features/closure/closureModel").ClosureApproval[];
    assurance?: import("./features/assurance/model").AssuranceState;
    assuranceSummary?: import("./features/assurance/model").AssuranceSummary;
    invalidated?: string;
    approvedAt?: string;
    revision: number;
    scope?: Omit<Scope, "plan" | "build">;
    planning?: import("./features/planning/sections").Planning;
    planningBaseline?: {
      at: string; by: string; revision: number; scope: Omit<Scope,"plan"|"build">;
      plan: string; build: string; planning: import("./features/planning/sections").Planning;
    };
    planningHistory?: { at: string; section: string; detail: string; actor: string; revision: number }[];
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
      assigneeId?: string;
      severity?: string;
      priority?: string;
      caseIds?: number[];
      knownIssue?: boolean;
      workaround?: string;
      foundInProduction?: boolean;
      history?: { at:string; status:string; attempt?:number }[];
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
export type DesktopProviders = { google: boolean; github: boolean };

export type Session = {
  role: string;
  roles?: string[];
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
