import type { AssuranceCase, AssuranceCaseStatus } from "./model";
import type { StageDocument } from "../stlcDocuments";

export type AssuranceExport = Pick<AssuranceCase, "title" | "description" | "rootId" | "nodes" | "edges" | "environmentId" | "deviceId"> & {
  id: string;
  build: string;
  revision: number;
  exportedAt: string;
  draft?: boolean;
  assessment?: AssuranceCaseStatus;
  comments?: AssuranceCase["comments"];
  approvals?: AssuranceCase["approvals"];
  objections?: AssuranceCase["objections"];
  acceptances?: AssuranceCase["acceptances"];
  history?: AssuranceCase["history"];
};

type Node = AssuranceCase["nodes"][number];
type Ref = NonNullable<Node["refs"]>[number];

const entities: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;", "\r": "&#13;", "\n": "&#10;", "\t": "&#9;" };

function xml(value: string) {
  return Array.from(value).filter(char => {
    const cp = char.codePointAt(0)!;
    return cp === 9 || cp === 10 || cp === 13 || (cp >= 32 && cp <= 0xd7ff) ||
      (cp >= 0xe000 && cp <= 0xfffd) || cp >= 0x10000;
  }).map(char => entities[char] ?? char).join("");
}

function lang(field: "name" | "value", value: string) {
  return `<${field} lang="en" content="${xml(value)}"/>`;
}

function multilingual(field: "key" | "content", value: string) {
  return `<${field}>${lang("value", value)}</${field}>`;
}

function sourceReference(ref: Ref) {
  return [ref.kind + " " + ref.id, ref.requirementId === undefined ? "" : `requirement ${ref.requirementId}`,
    ref.revision === undefined ? "" : `revision ${ref.revision}`,
    ref.attachmentId === undefined ? "" : "linked attachment",
  ].filter(Boolean).join(" · ");
}

/** SACM 2.3 argument and artifact packages using the normative MOF role names. */
export function exportSacm(model: AssuranceExport) {
  const nodes = new Map(model.nodes.map((node, index) => [node.id, { node, id: `N${index + 1}` }]));
  const artifact: string[] = [];
  const argument: string[] = [];
  let sequence = 0;
  const metadata = (values: [string, string | undefined][]) => values.filter(([, value]) => value?.trim()).map(([key, value]) =>
    `<taggedValue xmi:id="M${++sequence}">${multilingual("key", key)}${multilingual("content", value!)}</taggedValue>`).join("");
  const describe = (value: string) => value.trim() ? `<description xmi:id="M${++sequence}">${multilingual("content", value)}</description>` : "";
  const element = (type: string, id: string, name: string, attrs = "", details = "") =>
    `<argumentElement xmi:type="sacm:${type}" xmi:id="${id}"${attrs}>${lang("name", name)}${details}</argumentElement>`;
  const relationship = (type: string, source: string[], target: string, reasoning?: string) => {
    if (!source.length) return;
    const attrs = ` source="${source.join(" ")}" target="${target}"${reasoning ? ` reasoning="${reasoning}"` : ""}`;
    argument.push(element(type, `R${++sequence}`, type.replace(/([a-z])([A-Z])/g, "$1 $2"), attrs));
  };
  const code = (node: Node) => node.code ? `${node.code} · ${node.title}` : node.title;
  for (const { node, id } of nodes.values()) {
    const assessment = model.assessment?.nodes[node.id];
    const approval = model.approvals?.filter(entry => entry.nodeId === node.id && !entry.invalidatedAt).at(-1);
    const acceptance = model.acceptances?.filter(entry => entry.nodeId === node.id && !entry.invalidatedAt).at(-1);
    const details = describe(node.description ?? "") + metadata([
      ["probem.node.id", node.id], ["probem.gsn.kind", node.kind], ["probem.gsn.code", node.code],
      ["probem.status", assessment?.status], ["probem.status.reason", assessment?.reason],
      ["probem.source.records", node.refs?.map(sourceReference).join("\n")],
      ["probem.review.approved", approval ? "true" : "false"],
      ["probem.review.actor", approval?.actor], ["probem.review.at", approval?.at],
      ["probem.acceptance.actor", acceptance?.actor], ["probem.acceptance.until", acceptance?.until],
      ["probem.acceptance.endorsedBy", acceptance?.endorsements?.map(row => row.actor).join(", ")],
    ]);
    if (["Goal", "Context", "Assumption", "Justification"].includes(node.kind)) {
      const declaration = node.kind === "Assumption" ? "assumed" : assessment?.status === "Failed" ? "defeated" :
        node.undeveloped || !assessment || assessment.status !== "Supported" ? "needsSupport" : "asserted";
      argument.push(element("Claim", id, code(node), ` assertionDeclaration="${declaration}"`, details));
    } else if (node.kind === "Strategy") {
      argument.push(element("ArgumentReasoning", id, code(node), "", details));
    } else {
      artifact.push(`<artifactElement xmi:type="sacm:Artifact" xmi:id="A${id}">${lang("name", code(node))}${details}</artifactElement>`);
      argument.push(element("ArtifactReference", id, code(node), ` referencedArtifactElement="A${id}"`));
    }
  }
  const children = new Map<string, AssuranceCase["edges"]>();
  for (const edge of model.edges) {
    if (!nodes.has(edge.from) || !nodes.has(edge.to)) continue;
    const group = children.get(edge.from) ?? [];
    group.push(edge);
    children.set(edge.from, group);
  }
  for (const { node, id } of nodes.values()) {
    const outgoing = children.get(node.id) ?? [];
    const context = outgoing.filter(edge => edge.kind === "InContextOf").map(edge => nodes.get(edge.to)!.id);
    relationship("AssertedContext", context, id);
    if (node.kind !== "Goal") continue;
    const direct = outgoing.filter(edge => edge.kind === "SupportedBy").map(edge => nodes.get(edge.to)!);
    relationship("AssertedInference", direct.filter(({ node }) => node.kind === "Goal").map(({ id }) => id), id);
    relationship("AssertedEvidence", direct.filter(({ node }) => node.kind === "Solution").map(({ id }) => id), id);
    for (const strategy of direct.filter(({ node }) => node.kind === "Strategy")) {
      const source = (children.get(strategy.node.id) ?? []).filter(edge => edge.kind === "SupportedBy")
        .map(edge => nodes.get(edge.to)!.id);
      relationship("AssertedInference", source, id, strategy.id);
    }
  }
  const caseMetadata = metadata([
    ["probem.case.id", model.id], ["probem.root.node", model.rootId],
    ["probem.case.status", model.assessment?.status], ["probem.case.draft", String(model.draft ?? true)],
    ["probem.build", model.build], ["probem.revision", String(model.revision)],
    ["probem.environment", model.environmentId], ["probem.device", model.deviceId],
    ["probem.exported.at", model.exportedAt],
    ["probem.gsn.relations", model.edges.map(edge => `${edge.from} ${edge.kind} ${edge.to}`).join("\n")],
  ]);
  return `<?xml version="1.0" encoding="UTF-8"?>
<sacm:AssuranceCasePackage xmlns:sacm="http://www.omg.org/spec/SACM/20220301" xmlns:xmi="http://www.omg.org/spec/XMI/20131001" xmi:id="Case">
  ${lang("name", model.title)}${describe(model.description ?? "")}${caseMetadata}
  <argumentPackage xmi:id="Arguments">${lang("name", "Argument")}
    ${argument.join("\n    ")}
  </argumentPackage>
  <artifactPackage xmi:id="Artifacts">${lang("name", "Evidence and context")}
    ${artifact.join("\n    ")}
  </artifactPackage>
</sacm:AssuranceCasePackage>`;
}

export async function exportAssurancePdf(model: AssuranceExport, project: string) {
  const document = assurancePdfDocument(model, project);
  const { renderPdf } = await import("../stlcPdf");
  return renderPdf([document]);
}

export function assurancePdfDocument(model: AssuranceExport, project: string): StageDocument {
  const nodeName = (id: string) => {
    const node = model.nodes.find(row => row.id === id);
    return node ? `${node.code ?? node.kind} · ${node.title}` : id;
  };
  return {
    stage: "Assurance Case", side: "outputs", project, revision: model.revision,
    generatedAt: model.exportedAt, build: model.build, redacted: false, version: undefined,
    sections: [
      {
        name: "Case summary", rows: [{
          Case: model.title, Scope: model.description,
          "Root claim": nodeName(model.rootId), Status: model.assessment?.status ?? "Undeveloped",
          Review: model.assessment?.approved ? "Approved" : "Draft",
          Environment: model.environmentId, Device: model.deviceId,
        }],
      },
      {
        name: "Argument and evidence", rows: model.nodes.map(node => ({
          Element: nodeName(node.id), Type: node.kind, Rationale: node.description,
          Status: model.assessment?.nodes[node.id]?.status,
          Reason: model.assessment?.nodes[node.id]?.reason,
          Evidence: node.refs?.map(sourceReference).join("\n"),
          "Undeveloped marker": Boolean(node.undeveloped),
        })),
      },
      {
        name: "GSN relationships", rows: model.edges.map(edge => ({
          From: nodeName(edge.from), Relation: edge.kind, To: nodeName(edge.to),
        })),
      },
      {
        name: "Reviews and acceptance", rows: [
          ...(model.approvals ?? []).map(review => ({
            Type: "Approval", Element: nodeName(review.nodeId), Actor: review.actor, At: review.at,
            Status: review.invalidatedAt ? "Invalidated" : "Current", Reason: review.text,
          })),
          ...(model.acceptances ?? []).map(acceptance => ({
            Type: "Accepted gap", Element: nodeName(acceptance.nodeId), Actor: acceptance.actor, At: acceptance.at,
            Status: acceptance.invalidatedAt ? "Invalidated" : `Expires ${acceptance.until}`,
            Reason: acceptance.text,
            Endorsements: acceptance.endorsements?.map(row => `${row.actor}: ${row.text}`).join("\n"),
          })),
        ],
      },
      {
        name: "Challenges and discussion", rows: [
          ...(model.objections ?? []).map(objection => ({
            Element: nodeName(objection.nodeId), RaisedBy: objection.actor, At: objection.at,
            Status: objection.resolvedAt ? `Resolved by ${objection.resolvedBy ?? "unknown"} at ${objection.resolvedAt}` : "Open",
            Challenge: objection.text,
            Discussion: [...(objection.replies ?? []), ...(objection.resolution ? [objection.resolution] : [])]
              .map(row => `${row.actor} (${row.at}): ${row.text}`).join("\n"),
          })),
          ...(model.comments ?? []).map(comment => ({
            Element: nodeName(comment.nodeId), RaisedBy: comment.actor, At: comment.at,
            Status: "Comment", Challenge: comment.text,
          })),
        ],
      },
      {
        name: "Case history", rows: (model.history ?? []).map(event => ({
          At: event.at, Actor: event.actor, Action: event.action, Detail: event.detail,
          Element: event.nodeId ? nodeName(event.nodeId) : undefined,
        })),
      },
    ],
  };
}
