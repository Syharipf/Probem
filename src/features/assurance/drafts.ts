import type { Requirement } from "../../workspace";
import type { AssuranceGraph, AssuranceNode, AssuranceRef } from "./model";
import type { Template } from "./templateCatalog";

const node = (kind: AssuranceNode["kind"], title: string, description: string, refs?: AssuranceRef[]): AssuranceNode =>
  ({ id: crypto.randomUUID(), kind, title, description, refs });

export function emptyAssurance(title: string, description = ""): AssuranceGraph {
  const root = node("Goal", title, description);
  root.undeveloped = true;
  return { title, description, rootId: root.id, nodes: [root], edges: [] };
}

function draftWithClaims(root: AssuranceNode, strategy: AssuranceNode, claims: AssuranceNode[]): AssuranceGraph {
  if (!claims.length) {
    root.undeveloped = true;
    return { title: root.title, description: root.description, rootId: root.id, nodes: [root], edges: [] };
  }
  const nodes = [root, strategy, ...claims.map(claim => ({ ...claim, undeveloped: true }))];
  return {
    title: root.title, description: root.description, rootId: root.id, nodes,
    edges: [{ from: root.id, to: strategy.id, kind: "SupportedBy" },
      ...claims.map(claim => ({ from: strategy.id, to: claim.id, kind: "SupportedBy" as const }))],
  };
}

export function draftFromTemplate(template: Template): AssuranceGraph {
  const root = node("Goal", template.title, template.description);
  const strategy = node("Strategy", "Assess each acceptance claim", "Review the evidence for each claim against the agreed scope and target build.");
  const claims = template.goals.map(title => node("Goal", title, ""));
  const evidence = claims.map(claim => {
    const result = node("Solution", "Evidence for " + firstLine(claim.title), "Link a current passing result or a reviewed project document.");
    result.undeveloped = true;
    return result;
  });
  const context = node("Context", "Target build and environment", "Select the build, environment, and device that limit this assurance argument.");
  context.undeveloped = true;
  const assumption = node("Assumption", "Assumptions require validation", "List service, data, and access assumptions. Link the project record that verifies each one.");
  assumption.undeveloped = true;
  const justification = node("Justification", "Why this strategy is sufficient", "Explain why these claims address the relevant requirements and risks.");
  justification.undeveloped = true;
  const nodes = [root, strategy, ...claims, ...evidence, context, assumption, justification];
  return {
    title:root.title, description:root.description, rootId:root.id, nodes,
    edges:[
      {from:root.id,to:strategy.id,kind:"SupportedBy"},
      ...claims.map(claim => ({from:strategy.id,to:claim.id,kind:"SupportedBy" as const})),
      ...claims.map((claim,index) => ({from:claim.id,to:evidence[index].id,kind:"SupportedBy" as const})),
      {from:root.id,to:context.id,kind:"InContextOf"},
      {from:root.id,to:assumption.id,kind:"InContextOf"},
      {from:strategy.id,to:justification.id,kind:"InContextOf"},
    ],
  };
}

const firstLine = (value: string) => {
  const first = value.trim().split(/\r?\n/)[0];
  return Array.from(first).slice(0, 220).join("");
};

export function draftFromRequirement(requirement: Requirement, mode: "criteria" | "risks"): AssuranceGraph {
  const requirementRef: AssuranceRef = { kind: "requirement", id: String(requirement.id) };
  const root = node("Goal", firstLine(requirement.title), "", [requirementRef]);
  if (mode === "risks") {
    const items = requirement.risks ?? [];
    if (items.length > 158) throw new Error("A draft can hold up to 158 linked risks. Start with a smaller requirement or an empty case.");
    const claims = items.map(risk => node("Goal", "Risk addressed · " + firstLine(risk.title), "", [
      { kind: "risk", id: String(risk.id), requirementId: requirement.id },
    ]));
    const strategy = node("Strategy", "Reason by linked risks", "Review the mitigation, residual risk and verifying evidence for each risk.");
    return draftWithClaims(root, strategy, claims);
  }
  const items = requirement.criteria ?? [];
  if (items.length > 158) throw new Error("A draft can hold up to 158 linked criteria. Start with a smaller requirement or an empty case.");
  const claims = items.map(criterion => node("Goal", firstLine(criterion.format === "Text" ? criterion.text : criterion.then) || "Acceptance criterion " + criterion.id, "", [
    { kind: "criterion", id: String(criterion.id), requirementId: requirement.id },
  ]));
  const strategy = node("Strategy", "Reason by acceptance criteria", "Review each criterion against evidence from the selected release scope.");
  return draftWithClaims(root, strategy, claims);
}

export function reuseBranch(source: AssuranceGraph, rootId: string): AssuranceGraph {
  const root = source.nodes.find(row => row.id === rootId && row.kind === "Goal");
  if (!root) throw new Error("Choose a goal to reuse its argument branch.");
  const ids = new Map<string, string>();
  const pending = [root.id];
  while (pending.length) {
    const id = pending.pop()!;
    if (ids.has(id)) continue;
    ids.set(id, crypto.randomUUID());
    pending.push(...source.edges.filter(edge => edge.from === id).map(edge => edge.to));
  }
  const nodes = source.nodes.filter(row => ids.has(row.id)).map(row => ({
    ...row, id: ids.get(row.id)!, code: undefined,
    // The source graph remains auditable. A new release needs its own results.
    refs: row.refs?.filter(ref => ref.kind !== "attempt" && ref.kind !== "evidence")
      .map(ref => ({ ...ref, fingerprint: undefined })),
  }));
  return {
    title: root.title, description: root.description, rootId: ids.get(root.id)!, nodes,
    environmentId: source.environmentId, deviceId: source.deviceId,
    edges: source.edges.filter(edge => ids.has(edge.from) && ids.has(edge.to)).map(edge => ({
      ...edge, from: ids.get(edge.from)!, to: ids.get(edge.to)!,
    })),
  };
}
