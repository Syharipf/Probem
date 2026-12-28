import type { Requirement } from "../../workspace";
import { code } from "./model";
import type { TraceData } from "./trace";

export const emptyFilters = {
  query: "",
  status: "",
  priority: "",
  kind: "",
  archived: false,
  module: "",
  feature: "",
  assignee: "",
  tag: "",
  sourceType: "",
  source: "",
  coverage: "",
};
export type Filters = typeof emptyFilters;
export const facets = {
  module: "Module",
  feature: "Feature",
  assignee: "Assignee",
  tag: "Tag",
  sourceType: "Source type",
  source: "Source",
};
export type Facet = keyof typeof facets;
export function choices(items: Requirement[], field: Facet) {
  const values = items.flatMap((r) =>
    field === "tag" ? (r.tags ?? []) : [r[field]],
  );
  return [...new Set(values.filter(Boolean))].sort((a, b) =>
    a.localeCompare(b),
  );
}

export function coverageIndex(data?: TraceData) {
  const index = new Map<
    number,
    { criteria: number; cases: number; defects: number }
  >();
  if (!data) return index;
  for (const r of data.items) {
    index.set(r.id, {
      criteria: (r.criteria?.length ?? 0) + (r.acceptance?.trim() ? 1 : 0),
      cases: 0,
      defects: 0,
    });
  }
  const byCase = new Map<number, number>();
  for (const test of data.cases) {
    byCase.set(test.id, test.req);
    const row = index.get(test.req);
    if (row) row.cases++;
  }
  for (const defect of data.defects) {
    if ((defect.revision ?? data.revision) !== data.revision) continue;
    const id = byCase.get(defect.case);
    const row = id === undefined ? undefined : index.get(id);
    if (row) row.defects++;
  }
  return index;
}

export const coverageFilters = [
  "No acceptance criteria",
  "No test cases",
  "Missing either",
];
export function filterRows(
  items: Requirement[],
  filters: Filters,
  coverage: ReturnType<typeof coverageIndex>,
) {
  const term = filters.query.toLowerCase().trim();
  return items.filter((r) => {
    if (!!r.archived !== filters.archived) return false;
    for (const field of [
      "kind",
      "priority",
      "status",
      "module",
      "feature",
      "assignee",
      "sourceType",
      "source",
    ] as const) {
      if (filters[field] && filters[field] !== r[field]) return false;
    }
    if (filters.tag && !r.tags?.includes(filters.tag)) return false;
    const counts = coverage.get(r.id);
    if (filters.coverage === coverageFilters[0] && counts?.criteria)
      return false;
    if (filters.coverage === coverageFilters[1] && counts?.cases) return false;
    if (
      filters.coverage === coverageFilters[2] &&
      counts?.criteria &&
      counts.cases
    )
      return false;
    return (
      !term ||
      [
        code(r.id),
        r.title,
        r.description,
        r.module,
        r.assignee,
        r.feature,
        r.category,
        r.sourceType,
        ...(r.tags ?? []),
        r.source,
      ].some((v) => v?.toLowerCase().includes(term))
    );
  });
}

export type SavedFilter = { name: string; filters: Filters };
export function parseSavedFilters(raw: string | null): SavedFilter[] {
  if (!raw) return [];
  const list: unknown = JSON.parse(raw);
  if (!Array.isArray(list)) return [];
  return list.filter(
    (row) =>
      typeof row?.name === "string" &&
      row.name.trim() &&
      row.name.length <= 64 &&
      Object.entries(emptyFilters).every(
        ([k, v]) => typeof row.filters?.[k] === typeof v,
      ),
  );
}
