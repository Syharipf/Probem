import type { Clarification, Requirement } from "../../workspace";
import { code } from "./model";

export type QuestionRow = { r: Requirement; q: Clarification; key: string };

export function questionsByRequirement(items: Requirement[]) {
  const index = new Map<number, QuestionRow[]>();
  for (const r of items) {
    if (r.archived) continue;
    for (const q of r.clarifications ?? []) {
      const key = code(r.id) + " / Q-" + String(q.id).padStart(3, "0");
      const row = { r, q, key };
      for (const id of new Set([r.id, ...(q.requirementIds ?? [])])) {
        const entries = index.get(id) ?? [];
        entries.push(row);
        index.set(id, entries);
      }
    }
  }
  return index;
}

export function questionGroups(rows: QuestionRow[]) {
  const groups = new Map<
    string,
    { name: string; blockers: number; rows: QuestionRow[] }
  >();
  for (const row of rows) {
    const name = row.q.assignee?.trim() || "";
    const key = name.toLowerCase();
    const group = groups.get(key) ?? { name, blockers: 0, rows: [] };
    group.rows.push(row);
    if (row.q.blocking && row.q.status !== "Resolved") group.blockers++;
    groups.set(key, group);
  }
  return [...groups.values()].sort(
    (a, b) =>
      b.blockers - a.blockers ||
      b.rows.length - a.rows.length ||
      a.name.localeCompare(b.name),
  );
}

export function questionRecap(name: string, rows: QuestionRow[]) {
  return [
    "Questions for " + (name || "Unassigned"),
    ...rows.map(({ r, q, key }) =>
      [
        key + " · " + r.title,
        q.requirementIds?.length &&
          "Also affects " + q.requirementIds.map(code).join(", "),
        [
          q.status,
          q.blocking && q.status !== "Resolved" && "Blocking",
          q.dueDate && "Due " + q.dueDate,
        ]
          .filter(Boolean)
          .join(" · "),
        q.question,
        q.context && "Context · " + q.context,
        q.answer && "Answer · " + q.answer,
        q.reference && "Reference · " + q.reference,
      ]
        .filter(Boolean)
        .join("\n"),
    ),
  ].join("\n\n");
}

export function decisionCsv(rows: QuestionRow[]) {
  function cell(value = "") {
    const text = /^\s*[=+@\-]/.test(value) ? "'" + value : value;
    return '"' + text.replaceAll('"', '""') + '"';
  }
  const table = [
    [
      "Question ID",
      "Requirement",
      "Linked requirements",
      "Question",
      "Decision",
      "Resolved at",
      "Decided by",
      "Answer owner",
      "Reference",
    ],
    ...rows
      .filter(({ q }) => q.status === "Resolved")
      .map(({ r, q, key }) => [
        key,
        r.title,
        q.requirementIds?.map(code).join(", "),
        q.question,
        q.answer,
        q.resolvedAt,
        q.decidedBy,
        q.assignee,
        q.reference,
      ]),
  ];
  return table.map((row) => row.map(cell).join(",")).join("\r\n") + "\r\n";
}
