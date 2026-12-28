import { useState } from "react";
import { Search, X } from "lucide-react";
import { kinds, priorities, statuses, type Requirement } from "../../workspace";
import { Picker } from "./Picker";
import {
  choices,
  coverageFilters,
  emptyFilters,
  facets,
  parseSavedFilters,
  type Facet,
  type Filters,
  type SavedFilter,
} from "./filters";
import type { BulkChange } from "./model";

export function RequirementFilters({
  items,
  filters,
  apply,
  storageKey,
}: {
  items: Requirement[];
  filters: Filters;
  apply: (next: Filters) => void;
  storageKey?: string;
}) {
  const [expanded, expand] = useState(false);
  const [saving, save] = useState(false);
  const [name, rename] = useState("");
  const [error, fail] = useState("");
  const [saved, setSaved] = useState<SavedFilter[]>(() => {
    try {
      return storageKey
        ? parseSavedFilters(localStorage.getItem(storageKey))
        : [];
    } catch {
      return [];
    }
  });
  function updateSaved(next: SavedFilter[]) {
    try {
      if (storageKey) localStorage.setItem(storageKey, JSON.stringify(next));
      setSaved(next);
      rename("");
      save(false);
      fail("");
    } catch {
      fail("Could not update saved filters. Check browser storage.");
    }
  }
  const facetKeys = Object.keys(facets) as Facet[];
  const activeCount = facetKeys.filter((key) => filters[key]).length;
  const duplicate = saved.some(
    (v) => v.name.toLowerCase() === name.trim().toLowerCase(),
  );
  return (
    <>
      <div className="reqToolbar">
        <label className="reqSearch">
          <Search />
          <input
            aria-label="Search requirements"
            placeholder="Search ID, title, module, tag…"
            type="search"
            value={filters.query}
            onChange={(e) => apply({ ...filters, query: e.target.value })}
          />
        </label>
        {(
          [
            ["kind", "Type", "All types", kinds],
            ["priority", "Priority", "All priorities", priorities],
            ["status", "Status", "All statuses", statuses],
            ["coverage", "Coverage", "All coverage", coverageFilters],
          ] as const
        ).map(([key, label, placeholder, options]) => (
          <Picker
            key={key}
            label={label + " filter"}
            value={filters[key]}
            options={options}
            placeholder={placeholder}
            clear
            onChange={(v) => apply({ ...filters, [key]: v })}
          />
        ))}
        <Picker
          label="Show records"
          value={filters.archived ? "Archived" : "Active"}
          options={["Active", "Archived"]}
          onChange={(v) => apply({ ...filters, archived: v === "Archived" })}
        />
        <button aria-expanded={expanded} onClick={() => expand(!expanded)}>
          More filters{activeCount ? " (" + activeCount + ")" : ""}
        </button>
        {Object.values(filters).some(Boolean) && (
          <>
            <button onClick={() => apply(emptyFilters)}>Clear filters</button>
            <button aria-expanded={saving} onClick={() => save(!saving)}>
              Save filter
            </button>
          </>
        )}
      </div>
      {expanded && (
        <div className="reqButtons savedFilters uiSurfaceReveal">
          {facetKeys.map((key) => (
            <Picker
              key={key}
              label={facets[key] + " filter"}
              value={filters[key]}
              options={choices(items, key)}
              placeholder={facets[key]}
              clear
              searchable
              display={(value) => facets[key] + " · " + value}
              onChange={(v) => apply({ ...filters, [key]: v })}
            />
          ))}
        </div>
      )}
      {saving && (
        <form
          className="reqButtons savedFilters uiSurfaceReveal"
          onSubmit={(event) => {
            event.preventDefault();
            if (name.trim() && !duplicate)
              updateSaved([...saved, { name: name.trim(), filters }]);
          }}
        >
          <input
            autoFocus
            required
            maxLength={64}
            aria-label="Filter name"
            placeholder="Filter name"
            value={name}
            onChange={(e) => rename(e.target.value)}
          />
          <button disabled={!name.trim() || duplicate}>Save</button>
          <button type="button" onClick={() => save(false)}>
            Cancel
          </button>
          <small>
            {duplicate
              ? "Choose a different name."
              : storageKey
                ? "Saved on this device."
                : "Available until reload."}
          </small>
        </form>
      )}
      {error && <p role="alert">{error}</p>}
      {saved.length > 0 && (
        <div
          className="reqButtons savedFilters filterChoices uiSurfaceReveal"
          role="group"
          aria-label="Saved filters"
        >
          {saved.map((entry) => (
            <span key={entry.name}>
              <button
                className="filterChoice"
                onClick={() => {
                  apply(entry.filters);
                  expand(facetKeys.some((key) => entry.filters[key]));
                }}
                aria-pressed={
                  JSON.stringify(entry.filters) === JSON.stringify(filters)
                }
              >
                {entry.name}
              </button>
              <button
                aria-label={"Delete saved filter " + entry.name}
                onClick={() =>
                  updateSaved(saved.filter((row) => row !== entry))
                }
              >
                <X />
              </button>
            </span>
          ))}
        </div>
      )}
    </>
  );
}

export function BulkProperties({
  items,
  disabled,
  bulk,
}: {
  items: Requirement[];
  disabled: boolean;
  bulk: (patch: BulkChange) => void;
}) {
  const [field, choose] = useState("");
  const actions = {
    assignee: "Set assignee",
    module: "Set module",
    feature: "Set feature",
    addTag: "Add tag",
    removeTag: "Remove tag",
  };
  const key = field as keyof typeof actions;
  const tag = key === "addTag" || key === "removeTag";
  return (
    <>
      <Picker
        label="Bulk edit field"
        placeholder="Edit fields"
        disabled={disabled}
        value={field}
        options={Object.keys(actions)}
        clear
        onChange={choose}
        display={(v) => actions[v as keyof typeof actions]}
      />
      {key && (
        <Picker
          key={key}
          label={actions[key]}
          disabled={disabled}
          placeholder={tag ? "Choose tag" : "Choose " + key}
          value=""
          options={choices(items, tag ? "tag" : key)}
          searchable
          create={key !== "removeTag"}
          onChange={(value) => bulk({ [key]: value })}
        />
      )}
      {key && !tag && (
        <button disabled={disabled} onClick={() => bulk({ [key]: "" })}>
          Clear {key}
        </button>
      )}
    </>
  );
}
