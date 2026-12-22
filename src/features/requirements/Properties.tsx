import { ChevronDown, X } from "lucide-react";
import {
  kinds,
  priorities,
  statuses,
  type Requirement,
  type RequirementFields,
} from "../../workspace";
import { code } from "./model";
import { Picker } from "./Picker";

const categories: Record<RequirementFields["kind"], string[]> = {
  Functional: [
    "Authentication",
    "Authorization",
    "Data Management",
    "Transaction",
    "Validation",
    "Notification",
    "Reporting",
    "Integration",
  ],
  "Non-Functional": [
    "Performance",
    "Security",
    "Usability",
    "Reliability",
    "Compatibility",
    "Maintainability",
    "Scalability",
    "Accessibility",
  ],
  "Business Rule": ["Eligibility", "Pricing", "Limits", "Policy"],
  Constraint: ["Technical", "Legal", "Operational", "Schedule"],
  Interface: ["API", "User Interface", "Hardware", "External System"],
};
const sources = [
  "Personal Idea",
  "User Story",
  "Business Requirement",
  "PRD",
  "SRS",
  "Figma",
  "API Documentation",
  "Bug Report",
  "Other",
];
function unique(values: string[]) {
  const seen = new Set<string>();
  return values.filter((v) => {
    if (!v || seen.has(v.toLowerCase())) return false;
    seen.add(v.toLowerCase());
    return true;
  });
}
type Props = {
  items: Requirement[];
  id?: number;
  draft: RequirementFields;
  edit: (draft: RequirementFields) => void;
};
export function Properties({ items, id, draft, edit }: Props) {
  const related = items.filter((r) => r.kind === draft.kind);
  const modules = unique(items.map((r) => r.module));
  const features = unique(
    items
      .filter((r) => !draft.module || r.module === draft.module)
      .map((r) => r.feature),
  );
  const tags = unique(items.flatMap((r) => r.tags ?? []));
  const byId = new Map(items.map((r) => [r.id, r]));
  const excluded = new Set<number>();
  if (id) {
    const dependents = new Map<number, number[]>();
    for (const item of items)
      for (const dep of item.dependencies ?? []) {
        if (!dependents.has(dep)) dependents.set(dep, []);
        dependents.get(dep)!.push(item.id);
      }
    excluded.add(id);
    for (const key of excluded)
      for (const dependent of dependents.get(key) ?? [])
        excluded.add(dependent);
  }
  const dependencies = items
    .filter((r) => !r.archived && !excluded.has(r.id))
    .map((r) => String(r.id));
  const dependencyLabel = (key: string) =>
    code(+key) + " · " + (byId.get(+key)?.title ?? "Unknown");
  function choice(
    name:
      | "kind"
      | "category"
      | "module"
      | "feature"
      | "status"
      | "priority"
      | "sourceType",
    label: string,
    options: readonly string[],
    create = false,
  ) {
    const optional = create || name === "sourceType";
    return (
      <div className="pickField">
        {label}
        <Picker
          label={label}
          value={draft[name]}
          options={options}
          clear={optional}
          placeholder="None"
          searchable={optional}
          create={create}
          onChange={(v) => {
            if (v === draft[name]) return;
            edit({
              ...draft,
              [name]: v,
              ...(name === "kind" ? { category: "" } : {}),
            });
          }}
        />
      </div>
    );
  }
  function multi(
    label: string,
    options: string[],
    values: string[],
    update: (next: string[]) => void,
    display?: (value: string) => string,
  ) {
    const create = !display;
    return (
      <div className="pickField">
        {label}
        {!!values.length && (
          <div className="pickChips">
            {values.map((v) => (
              <button
                key={v}
                type="button"
                aria-label={"Remove " + (display?.(v) ?? v)}
                onClick={() => update(values.filter((x) => x !== v))}
              >
                <span>{display?.(v) ?? v}</span>
                <X />
              </button>
            ))}
          </div>
        )}
        <Picker
          label={label}
          value=""
          display={display}
          placeholder={create ? "Add tag…" : "Link requirement…"}
          create={create}
          searchable
          options={options.filter((v) => !values.includes(v))}
          disabled={create && values.length >= 50}
          onChange={(v) => {
            if (!values.some((x) => x.toLowerCase() === v.toLowerCase()))
              update([...values, v]);
          }}
        />
      </div>
    );
  }
  return (
    <>
      <div className="propertyGrid">
        {choice("kind", "Type", kinds)}
        {choice(
          "category",
          "Category",
          unique([
            ...categories[draft.kind],
            ...related.map((r) => r.category),
          ]),
          true,
        )}
        {choice("module", "Module", modules, true)}
        {choice("feature", "Feature", features, true)}
        {choice("priority", "Priority", priorities)}
        {choice("status", "Status", statuses)}
      </div>
      <details className="reqMore">
        <summary>
          <ChevronDown />
          Additional information
        </summary>
        <div className="propertyGrid">
          {choice("sourceType", "Source type", sources)}
          <label>
            Source reference
            <input
              placeholder="Ticket, URL or document"
              value={draft.source}
              onChange={(e) => edit({ ...draft, source: e.target.value })}
            />
          </label>
          {multi("Tags", tags, draft.tags, (tags) => edit({ ...draft, tags }))}
          {multi(
            "Dependencies",
            dependencies,
            draft.dependencies.map(String),
            (ids) => edit({ ...draft, dependencies: ids.map(Number) }),
            dependencyLabel,
          )}
          {draft.assignee && (
            <label>
              Assignee
              <input
                value={draft.assignee}
                onChange={(e) => edit({ ...draft, assignee: e.target.value })}
              />
            </label>
          )}
        </div>
      </details>
    </>
  );
}
