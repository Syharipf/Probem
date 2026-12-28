import { describe, expect, it } from "bun:test";
import { draftFromRequirement, reuseBranch } from "../src/features/assurance/drafts";
import { assurancePdfDocument, exportAssurancePdf, exportSacm, type AssuranceExport } from "../src/features/assurance/exports";
import type { AssuranceGraph } from "../src/features/assurance/model";
import type { Requirement } from "../src/workspace";

const requirement: Requirement = {
  id: 130, title: "Browser compatibility", description: "", kind: "Functional", priority: "High",
  module: "Web", category: "Compatibility", feature: "Checkout", sourceType: "Product", tags: [],
  dependencies: [], source: "QA SIM", assignee: "", status: "Approved", attachments: [],
  criteria: [
    { id: 1301, format: "Gherkin", text: "", given: "supported browser", when: "checkout loads", then: "layout remains usable" },
    { id: 1302, format: "Text", text: "Unsupported browser has a clear notice", given: "", when: "", then: "" },
  ],
  risks: [{ id: 1, title: "Checkout breaks in an older browser", category: "Other", likelihood: 2, impact: 4, status: "Open", mitigation: "" }],
};

describe("Assurance Case", () => {
  it("drafts claims with direct requirement and AC references", () => {
    const graph = draftFromRequirement(requirement, "criteria");
    expect(graph.nodes.map(node => node.kind)).toEqual(["Goal", "Strategy", "Goal", "Goal"]);
    expect(graph.edges).toHaveLength(3);
    expect(graph.nodes[0].refs).toEqual([{ kind: "requirement", id: "130" }]);
    expect(graph.nodes.slice(2).map(node => node.refs?.[0])).toEqual([
      { kind: "criterion", id: "1301", requirementId: 130 },
      { kind: "criterion", id: "1302", requirementId: 130 },
    ]);
    expect(graph.nodes.slice(2).every(node => node.undeveloped)).toBe(true);
  });

  it("copies a branch with new IDs and drops old execution evidence", () => {
    const source: AssuranceGraph = {
      title: "Old release", rootId: "g", nodes: [
        { id: "g", code: "G1", kind: "Goal", title: "Checkout works", refs: [{ kind: "requirement", id: "130" }] },
        { id: "proof", code: "Sn1", kind: "Solution", title: "Old run", refs: [
          { kind: "attempt", id: "25", revision: 1 },
          { kind: "evidence", id: "25", attachmentId: "opaque-file-id" },
          { kind: "criterion", id: "1301", requirementId: 130 },
        ] },
        { id: "unused", kind: "Assumption", title: "Outside branch" },
      ], edges: [{ from: "g", to: "proof", kind: "SupportedBy" }],
    };
    const draft = reuseBranch(source, "g");
    expect(draft.nodes).toHaveLength(2);
    expect(draft.nodes.every(node => node.id !== "g" && node.id !== "proof" && !node.code)).toBe(true);
    expect(draft.nodes[1].refs).toEqual([{ kind: "criterion", id: "1301", requirementId: 130 }]);
    expect(source.nodes[1].refs).toHaveLength(3);
  });

  it("exports all GSN element kinds and valid SACM relationship families", () => {
    const nodes: AssuranceGraph["nodes"] = [
      { id: "g", code: "G1", kind: "Goal", title: "Release <ready> & safe" },
      { id: "s", code: "S1", kind: "Strategy", title: "Reason by risk" },
      { id: "g2", code: "G2", kind: "Goal", title: "Access is controlled" },
      { id: "sn", code: "Sn1", kind: "Solution", title: "Current run", refs: [{ kind: "evidence", id: "25", attachmentId: "opaque-file-id" }] },
      { id: "c", code: "C1", kind: "Context", title: "Staging build" },
      { id: "a", code: "A1", kind: "Assumption", title: "Identity service is available" },
      { id: "j", code: "J1", kind: "Justification", title: "Risk-based scope" },
    ];
    const graph: AssuranceGraph = {
      title: "A <case> & review", description: "Bounded release claim", rootId: "g", nodes,
      edges: [
        { from: "g", to: "s", kind: "SupportedBy" },
        { from: "s", to: "g2", kind: "SupportedBy" },
        { from: "g2", to: "sn", kind: "SupportedBy" },
        { from: "g", to: "c", kind: "InContextOf" },
        { from: "g", to: "a", kind: "InContextOf" },
        { from: "s", to: "j", kind: "InContextOf" },
      ],
    };
    const model: AssuranceExport = {
      ...graph, id: "case-id", build: "build-1", revision: 4, exportedAt: "2026-12-24T00:00:00Z",
      assessment: { id: "case-id", title: graph.title, rootId: "g", status: "Undeveloped", gaps: 7,
        nodes: Object.fromEntries(nodes.map(node => [node.id, { status: "Undeveloped", reason: "Needs support" }])) },
    };
    const xml = exportSacm(model);
    expect(xml).toContain("<sacm:AssuranceCasePackage");
    expect(xml).toContain("name lang=\"en\" content=\"A &lt;case&gt; &amp; review\"");
    expect(xml).toContain("xmi:type=\"sacm:ArgumentReasoning\"");
    expect(xml).toContain("xmi:type=\"sacm:ArtifactReference\"");
    expect(xml).toContain("xmi:type=\"sacm:Artifact\"");
    expect(xml).toContain("assertionDeclaration=\"assumed\"");
    expect(xml).toContain("xmi:type=\"sacm:AssertedInference\"");
    expect(xml).toContain("xmi:type=\"sacm:AssertedEvidence\"");
    expect(xml).toContain("xmi:type=\"sacm:AssertedContext\"");
    expect(xml).toContain("linked attachment");
    expect(xml).not.toContain("opaque-file-id");
  });

  it("puts approval, acceptance, challenge discussion and history into a renderable PDF", async () => {
    const model: AssuranceExport = {
      title: "Release case", rootId: "g", nodes: [{ id: "g", code: "G1", kind: "Goal", title: "Release is ready" }], edges: [],
      id: "case-id", build: "build-1", revision: 3, exportedAt: "2026-12-24T00:00:00Z",
      approvals: [{ id: "approval", nodeId: "g", actor: "QA Lead", at: "2026-12-24T00:00:00Z", text: "Reviewed" }],
      acceptances: [{ id: "acceptance", nodeId: "g", actor: "QA Lead", at: "2026-12-24T00:00:00Z", text: "Known gap", until: "2026-12-30T00:00:00Z" }],
      objections: [{ id: "challenge", nodeId: "g", actor: "Developer", at: "2026-12-24T00:00:00Z", text: "Evidence is old",
        replies: [{ id: "reply", nodeId: "g", actor: "QA", at: "2026-12-24T01:00:00Z", text: "Retest is scheduled" }] }],
      comments: [{ id: "comment", nodeId: "g", actor: "PM", at: "2026-12-24T02:00:00Z", text: "Track after release" }],
      history: [{ at: "2026-12-24T00:00:00Z", actor: "QA", action: "save", detail: "Draft saved" }],
    };
    const pdf = assurancePdfDocument(model, "Probem QA");
    const sections = new Map(pdf.sections.map(section => [section.name, section.rows]));
    expect(sections.get("Reviews and acceptance")?.length).toBe(2);
    expect(sections.get("Challenges and discussion")?.length).toBe(2);
    expect(sections.get("Case history")?.length).toBe(1);
    expect(JSON.stringify(sections.get("Challenges and discussion"))).toContain("Retest is scheduled");
    const encoded = await exportAssurancePdf(model, "Probem QA");
    expect(atob(encoded).slice(0, 5)).toBe("%PDF-");
  });
});
