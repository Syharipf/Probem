import { useState } from "react";
import { ChevronDown, Pencil, Plus, Search, Trash2, X } from "lucide-react";
import {
  riskCategories,
  riskStatuses,
  type Requirement,
  type Risk,
} from "../../workspace";
import { code } from "./model";
import { Picker } from "./Picker";
import { RiskMatrix } from "./RiskMatrix";
import {
  score,
  level,
  matches,
  type Rating,
  riskCode,
  unresolved,
  urgent,
  missingMitigation,
} from "./riskModel";
import "./risk-register.css";

type Props = {
  active: Requirement[];
  busy: boolean;
  locked: boolean;
  message: string;
  error: string;
  start: (owner: Requirement, risk?: Risk) => void;
  remove: (owner: Requirement, risk: Risk) => Promise<void>;
};
const scopes = [
  { name: "All risks", test: () => true },
  { name: "Unresolved", test: unresolved },
  { name: "Unresolved high & critical", test: urgent },
  { name: "High & critical without mitigation", test: missingMitigation },
];
export function RiskRegister({
  active,
  busy,
  locked,
  message,
  error,
  start,
  remove,
}: Props) {
  const [scope, setScope] = useState(0);
  const [query, search] = useState("");
  const [status, setStatus] = useState("");
  const [category, setCategory] = useState("");
  const [requirement, setRequirement] = useState("");
  const [cell, pick] = useState<Rating>();
  const [expanded, expand] = useState("");
  const [deleting, confirm] = useState("");
  const [order, sort] = useState("Highest score");
  const labels = new Map(
    active.map((r) => [String(r.id), code(r.id) + " · " + r.title]),
  );
  const rows = active.flatMap((owner) =>
    (owner.risks ?? []).map((risk) => ({
      owner,
      risk,
      key: code(owner.id) + " / " + riskCode(risk.id),
    })),
  );
  const term = query.trim().toLowerCase();
  const filtered = rows.filter(
    ({ owner, risk, key }) =>
      scopes[scope].test(risk) &&
      (!requirement || String(owner.id) === requirement) &&
      (!status || status === risk.status) &&
      (!category || category === risk.category) &&
      (!term ||
        [
          key,
          owner.title,
          owner.module,
          owner.feature,
          risk.title,
          risk.description,
          risk.mitigation,
          risk.category,
        ].some((v) => v?.toLowerCase().includes(term))),
  );
  const shown = filtered
    .filter(({ risk }) => matches(risk, cell))
    .sort((a, b) => {
      const byId = a.owner.id - b.owner.id || a.risk.id - b.risk.id;
      const byScore = score(b.risk) - score(a.risk);
      return order === "Requirement ID"
        ? byId
        : (order === "Lowest score" ? -byScore : byScore) || byId;
    });
  const target = active.find(
    (r) =>
      (!requirement || String(r.id) === requirement) &&
      (r.risks?.length ?? 0) < 100,
  );
  const legacy = active.filter((r) => r.risk?.trim());
  function resetSelection() {
    pick(undefined);
    confirm("");
    expand("");
  }
  function clear() {
    resetSelection();
    setScope(0);
    setCategory("");
    setStatus("");
    search("");
    setRequirement("");
  }
  return (
    <div className="riskBook">
      <div className="bookTotals">
        {scopes.map(({ name, test }, i) => (
          <button
            key={name}
            aria-pressed={scope === i}
            onClick={() => {
              clear();
              setScope(scope === i ? 0 : i);
            }}
          >
            <b>{rows.filter(({ risk }) => test(risk)).length}</b>
            {name}
          </button>
        ))}
        {!locked && (
          <button
            className="primary"
            onClick={() => target && start(target)}
            disabled={busy || !target}
          >
            <Plus />
            Add risk
          </button>
        )}
      </div>
      {error && <div role="alert">{error}</div>}
      {message && <small role="status">{message}</small>}
      {legacy.length > 0 && (
        <details className="legacyRisk">
          <summary>Original notes without scores · {legacy.length}</summary>
          {legacy.map((r) => (
            <p key={r.id}>
              {code(r.id)} · {r.title} — {r.risk}
            </p>
          ))}
        </details>
      )}
      <div className="riskLayout">
        <RiskMatrix
          rows={filtered.map((row) => row.risk)}
          editing={false}
          selected={cell}
          disabled={busy}
          choose={(v) => {
            resetSelection();
            if (!cell || !matches(v, cell)) pick(v);
          }}
        />
        <div className="bookList">
          <div className="riskFilters">
            <label className="reqSearch">
              <Search />
              <input
                type="search"
                placeholder="Search register…"
                aria-label="Search register"
                value={query}
                onChange={(e) => {
                  search(e.target.value);
                  resetSelection();
                }}
              />
            </label>
            <Picker
              label="Requirement filter"
              value={requirement}
              clear
              searchable
              placeholder="All requirements"
              options={[...labels.keys()]}
              display={(v) => labels.get(v) ?? ""}
              onChange={(v) => {
                setRequirement(v);
                resetSelection();
              }}
            />
            <Picker
              label="Category filter"
              value={category}
              clear
              placeholder="All categories"
              options={riskCategories}
              onChange={(v) => {
                setCategory(v);
                resetSelection();
              }}
            />
            <Picker
              label="Status filter"
              value={status}
              clear
              placeholder="All statuses"
              options={scope ? ["Open", "Mitigating"] : riskStatuses}
              onChange={(v) => {
                setStatus(v);
                resetSelection();
              }}
            />
            <Picker
              label="Sort risks"
              value={order}
              options={["Highest score", "Lowest score", "Requirement ID"]}
              onChange={sort}
            />
          </div>
          <div className="bookCaption">
            <small>
              {shown.length} of {rows.length} risks
            </small>
            {cell && (
              <button onClick={() => pick(undefined)}>
                Likelihood {cell.likelihood} × impact {cell.impact}
                <X />
              </button>
            )}
            {!!(
              scope ||
              requirement ||
              query ||
              category ||
              status ||
              cell
            ) && <button onClick={clear}>Clear filters</button>}
          </div>
          {!shown.length && (
            <div className="riskEmpty">
              <h2>{rows.length ? "No matching risks" : "No risks recorded"}</h2>
              <p>
                {rows.length
                  ? "Choose another filter or clear the selection."
                  : "Risks saved on active requirements appear here."}
              </p>
            </div>
          )}
          {shown.length > 0 && (
            <div className="recordLine recordHead bookOpen">
              <span>ID</span>
              <span>Risk</span>
              <span>Requirement</span>
              <span>Level</span>
              <span>Score</span>
              <span>Status</span>
            </div>
          )}
          {shown.map(({ risk, owner, key }) => (
            <article key={key} className="bookRow">
              <button
                className="recordLine bookOpen"
                aria-expanded={expanded === key}
                onClick={() => {
                  expand(expanded === key ? "" : key);
                  confirm("");
                }}
              >
                <span className="recordId">{key}</span>
                <strong>{risk.title}</strong>
                <span className="recordDetail" title={owner.title}>
                  {owner.title}
                </span>
                <span data-level={level(risk)}>{level(risk)}</span>
                <span className="riskScore">{score(risk)}</span>
                <span className="recordStatus" data-result={risk.status}>
                  {risk.status}
                </span>
                <ChevronDown />
              </button>
              {expanded === key && (
                <div className="bookMore">
                  <small>
                    {risk.category} · Likelihood {risk.likelihood} × impact{" "}
                    {risk.impact}
                  </small>
                  {risk.description && <p>{risk.description}</p>}
                  <p>
                    <strong>Mitigation</strong>{" "}
                    {risk.mitigation || "Not recorded"}
                  </p>
                  {!locked && (
                    <div className="riskActions">
                      {deleting === key ? (
                        <>
                          Delete {key}?
                          <button disabled={busy} onClick={() => confirm("")}>
                            Cancel
                          </button>
                          <button
                            disabled={busy}
                            onClick={() => {
                              confirm("");
                              void remove(owner, risk);
                            }}
                          >
                            Confirm delete
                          </button>
                        </>
                      ) : (
                        <>
                          <button disabled={busy} onClick={() => confirm(key)}>
                            <Trash2 />
                            Delete
                          </button>
                          <button
                            disabled={busy}
                            onClick={() => start(owner, risk)}
                          >
                            <Pencil />
                            Edit risk
                          </button>
                        </>
                      )}
                    </div>
                  )}
                </div>
              )}
            </article>
          ))}
        </div>
      </div>
    </div>
  );
}
