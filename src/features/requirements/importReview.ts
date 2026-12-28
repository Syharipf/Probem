import type { Requirement, RequirementFields } from "../../workspace";
import { fields } from "./model";

export type ImportRow = Pick<RequirementFields, "title"> &
  Partial<RequirementFields> & { id?: number };

export function reviewImport(rows: ImportRow[], existing: Requirement[], version?: number) {
  const current = new Map(existing.map((item) => [item.id, item]));
  const seen = new Set<number>();
  const duplicates = new Set<number>();
  for (const { id } of rows) {
    if (id === undefined) continue;
    if (seen.has(id)) duplicates.add(id);
    seen.add(id);
  }
  const items: ImportRow[] = [];
  let created = 0;
  const preview = rows.map((row) => {
    const { id, title, ...rest } = row;
    if (id === undefined) {
      created++;
      items.push(row);
      return { title, id, action: "New" };
    }
    const old = current.get(id);
    if (duplicates.has(id)) return { title, id, action: "Skipped · duplicate ID" };
    if (!old) return { title, id, action: "Skipped · unknown ID" };
    if (old.archived) return { title, id, action: "Skipped · archived" };
    const before = fields(old);
    const incoming = { title, ...rest };
    const changed = (Object.keys(incoming) as (keyof RequirementFields)[])
      .filter((key) => JSON.stringify(before[key]) !== JSON.stringify(incoming[key]))
      .map((key) => key + " · " + String(before[key] || "—") + " → " + String(incoming[key] || "—"));
    if (!changed.length) return { title, id, action: "Skipped · unchanged" };
    items.push(row);
    return { title, id, action: "Update", changed };
  });
  return { preview, items, created, version };
}
