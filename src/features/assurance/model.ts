import type { Workspace } from "../../workspace";
import type { StageProps } from "../stage";

export const assuranceNodeKinds = ["Goal", "Strategy", "Solution", "Context", "Assumption", "Justification"] as const;
export type AssuranceNodeKind = typeof assuranceNodeKinds[number];
export type AssuranceStatus = "Failed" | "Challenged" | "Stale" | "Undeveloped" | "Supported" | "Accepted";
export type AssuranceReferenceKind =
  | "requirement" | "criterion" | "risk" | "case" | "attempt" | "evidence" | "document" | "defect"
  | "environment" | "device" | "planning" | "assumption" | "clarification" | "deliverable" | "exitCriterion";
export type AssuranceRef = {
  kind: AssuranceReferenceKind;
  id: string;
  requirementId?: number;
  revision?: number;
  attachmentId?: string;
  expected?: string;
  fingerprint?: string;
};
export type AssuranceNode = {
  id: string;
  code?: string;
  kind: AssuranceNodeKind;
  title: string;
  description?: string;
  x?: number;
  y?: number;
  undeveloped?: boolean;
  refs?: AssuranceRef[];
};
export type AssuranceEdge = { from: string; to: string; kind: "SupportedBy" | "InContextOf" };
export type AssuranceGraph = {
  title: string;
  description?: string;
  rootId: string;
  nodes: AssuranceNode[];
  edges: AssuranceEdge[];
  environmentId?: string;
  deviceId?: string;
};
export type AssuranceEvent = { id?: string; at: string; actor: string; action: string; detail?: string; nodeId?: string };
export type AssuranceComment = { id: string; nodeId: string; at: string; actor: string; text: string };
export type AssuranceApproval = AssuranceComment & { fingerprint?: string; invalidatedAt?: string; active?: boolean };
export type AssuranceObjection = AssuranceComment & {
  replies?: AssuranceComment[];
  resolvedAt?: string;
  resolvedBy?: string;
  resolution?: AssuranceComment;
};
export type AssuranceAcceptance = AssuranceApproval & {
  until: string;
  endorsements?: AssuranceComment[];
  endorsedBy?: string;
  endorsedAt?: string;
};

export type AssuranceNodeStatus = { status: AssuranceStatus; reason: string; approved?: boolean; warnings?: string[] };
export type AssuranceCaseStatus = {
  id: string;
  title: string;
  rootId: string;
  status: AssuranceStatus;
  gaps: number;
  nodes: Record<string, AssuranceNodeStatus>;
  approved?: boolean;
  draft?: boolean;
  archived?: boolean;
};
export type AssuranceSummary = {
  cases: AssuranceCaseStatus[];
  gate: { enabled: boolean; passed: boolean; reason: string; caseIds?: string[] };
};
export type AssuranceSnapshot = {
  id: string;
  label: string;
  at: string;
  build: string;
  revision: number;
  graph: AssuranceGraph;
  summary: AssuranceCaseStatus;
  comments?: AssuranceComment[];
  approvals?: AssuranceApproval[];
  acceptances?: AssuranceAcceptance[];
  objections?: AssuranceObjection[];
};
export type AssuranceCase = AssuranceGraph & {
  id: string;
  draft?: boolean;
  archived?: boolean;
  history?: AssuranceEvent[];
  comments?: AssuranceComment[];
  approvals?: AssuranceApproval[];
  objections?: AssuranceObjection[];
  acceptances?: AssuranceAcceptance[];
  snapshots?: AssuranceSnapshot[];
};
export type AssuranceState = { cases: AssuranceCase[]; gate?: { caseIds: string[] } };
export type AssurancePanelProps = { stage: StageProps; item: AssuranceCase; assessment?: AssuranceCaseStatus; initialNodeId?: string };

type Source = { key: string; label: string; ref: AssuranceRef; page?: string };
const recordId = (prefix: string, id: number) => prefix + "-" + String(id).padStart(3, "0");
const short = (text: string) => text.length > 104 ? text.slice(0, 101) + "…" : text;

export function referenceKey(ref: AssuranceRef) {
  return [ref.kind, ref.requirementId ?? "", ref.id, ref.revision ?? "", ref.attachmentId ?? ""].join("|");
}

export function sourceOptions(state: Workspace["state"], nodeKind: AssuranceNodeKind): Source[] {
  const rows: Source[] = [];
  const add = (ref: AssuranceRef, label: string, page?: string) => {
    rows.push({ key: referenceKey(ref), ref, label: short(label), page });
  };
  if (nodeKind === "Goal") {
    for (const requirement of state.requirements) {
      if (requirement.archived) continue;
      const code = recordId("REQ", requirement.id);
      add({ kind: "requirement", id: String(requirement.id) }, code + " · " + requirement.title, "Details");
      for (const criterion of requirement.criteria ?? []) {
        add({ kind: "criterion", id: String(criterion.id), requirementId: requirement.id },
          code + " · AC " + criterion.id + " · " + (criterion.text || criterion.then), "Acceptance Criteria");
      }
      for (const risk of requirement.risks ?? []) {
        add({ kind: "risk", id: String(risk.id), requirementId: requirement.id },
          code + " · Risk " + risk.id + " · " + risk.title, "Risk Register");
      }
      for (const question of requirement.clarifications ?? []) {
        add({ kind: "clarification", id: String(question.id), requirementId: requirement.id },
          code + " · " + question.question, "Open Questions");
      }
    }
    for (const defect of state.defects) {
      add({ kind: "defect", id: String(defect.id) }, recordId("DEF", defect.id) + " · " + defect.title, "Defects");
    }
  }
  if (nodeKind === "Solution") {
    const tests = new Map(state.cases.map(row => [row.id, row]));
    for (const test of state.cases) {
      add({ kind: "case", id: String(test.id) }, recordId("TC", test.id) + " · " + test.title, "Test Cases");
    }
    for (const attempt of [...state.attempts].reverse()) {
      const label = "A" + attempt.id + " · " + attempt.status + " · " + (attempt.build || "Unknown build") +
        " · " + (tests.get(attempt.case)?.title ?? recordId("TC", attempt.case));
      const ref = { id: String(attempt.id), revision: state.revision };
      add({ ...ref, kind: "attempt" }, label, "Evidence");
      for (const file of attempt.attachments ?? []) {
        add({ ...ref, kind: "evidence", attachmentId: file }, "A" + attempt.id + " · " + file.slice(33), "Evidence");
      }
      if (attempt.evidence) add({ ...ref, kind: "evidence" }, "Text evidence · " + label, "Evidence");
    }
    for (const requirement of state.requirements) {
      if (requirement.archived) continue;
      for (const file of requirement.attachments ?? []) {
        add({ kind: "document", id: String(requirement.id), requirementId: requirement.id, attachmentId: file },
          recordId("REQ", requirement.id) + " · " + file.slice(33), "Details");
      }
    }
  }
  if (nodeKind === "Context") {
    for (const environment of state.catalog?.configuration ?? []) {
      add({ kind: "environment", id: environment.id }, environment.title, "Configuration");
    }
    for (const device of state.catalog?.devices ?? []) {
      add({ kind: "device", id: device.id }, device.title, "Devices & Browsers");
    }
  }
  if (nodeKind === "Assumption") {
    state.scope?.assumptionReviews?.forEach((row, index) => {
      add({ kind: "assumption", id: String(index + 1) }, row.assumption, "Scope & Objectives");
    });
  }
  const planningPages = {
    resources: "Resources & Estimation", schedule: "Schedule & Milestones", deliverables: "Deliverables",
    types: "Test Types", techniques: "Test Techniques", quality: "Quality Characteristics",
    mitigation: "Risk Mitigation", criteria: "Entry & Exit Criteria",
  } as const;
  for (const [section, page] of Object.entries(planningPages)) {
    for (const row of state.planning?.[section as keyof typeof planningPages] ?? []) {
      if (!row.id) continue;
      if (nodeKind === "Solution" && section === "deliverables") add({ kind: "deliverable", id: row.id }, row.title, page);
      if (nodeKind === "Goal" && section === "criteria" && row.phase === "Exit") add({ kind: "exitCriterion", id: row.id }, row.title, page);
      if (nodeKind === "Strategy" || nodeKind === "Context" || nodeKind === "Justification") {
        add({ kind: "planning", id: row.id }, page + " · " + row.title, page);
      }
    }
  }
  return rows;
}
