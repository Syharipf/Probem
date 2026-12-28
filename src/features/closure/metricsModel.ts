import type { Case, Requirement, Workspace } from "../../workspace";

export type DefectBucket = {
  label: string;
  total: number;
  open: number;
  closed: number;
  ids: number[];
};

export type DefectMetrics = {
  byModule: DefectBucket[];
  bySeverity: DefectBucket[];
  byAge: DefectBucket[];
  foundInProduction: number;
};

type Defect = Workspace["state"]["defects"][number];

const severityOrder = ["Critical", "High", "Medium", "Low", "Unknown"];
const ageOrder = ["0-6", "7-29", "30+", "Unknown"];

function add(groups: Map<string, DefectBucket>, label: string, defect: Defect) {
  const bucket = groups.get(label) ?? { label, total: 0, open: 0, closed: 0, ids: [] };
  bucket.ids.push(defect.id);
  bucket.total++;
  if (defect.status === "closed") bucket.closed++;
  else bucket.open++;
  groups.set(label, bucket);
}

function sorted(groups: Map<string, DefectBucket>, order?: string[]) {
  const rows = [...groups.values()];
  if (order) {
    return rows.sort(
      (a, b) =>
        (order.indexOf(a.label) + 1 || order.length + 1) -
          (order.indexOf(b.label) + 1 || order.length + 1) ||
        a.label.localeCompare(b.label),
    );
  }
  return rows.sort((a, b) => a.label.localeCompare(b.label));
}

export function defectMetrics(
  defects: Workspace["state"]["defects"],
  cases: Case[],
  requirements: Requirement[],
  now = Date.now(),
): DefectMetrics {
  const requirementByCase = new Map(cases.map((test) => [test.id, test.req]));
  const moduleById = new Map(
    requirements.map((requirement) => [requirement.id, requirement.module]),
  );
  const byModule = new Map<string, DefectBucket>();
  const bySeverity = new Map<string, DefectBucket>();
  const byAge = new Map<string, DefectBucket>();
  let foundInProduction = 0;

  for (const defect of defects) {
    const module =
      moduleById.get(requirementByCase.get(defect.case) ?? -1)?.trim() ||
      "Unknown";
    add(byModule, module, defect);

    const severity = defect.severity?.trim() || "Unknown";
    add(bySeverity, severity, defect);

    const created = Date.parse(defect.createdAt ?? "");
    const end = defect.status === "closed"
      ? Date.parse(defect.history?.filter((entry) => entry.status === "closed").at(-1)?.at ?? "")
      : now;
    const days = Number.isFinite(created) && Number.isFinite(end)
      ? Math.max(0, Math.floor((end - created) / 86_400_000))
      : undefined;
    add(
      byAge,
      days === undefined ? "Unknown" : days <= 6 ? "0-6" : days <= 29 ? "7-29" : "30+",
      defect,
    );

    if ((defect as Defect & { foundInProduction?: boolean }).foundInProduction)
      foundInProduction++;
  }

  return {
    byModule: sorted(byModule),
    bySeverity: sorted(bySeverity, severityOrder),
    byAge: sorted(byAge, ageOrder),
    foundInProduction,
  };
}
