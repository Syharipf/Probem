import { TestSteps } from "./TestSteps";
import { SideEditor } from "../SideEditor";
import { useEffect, useState, useId } from "react";
import { Plus, Search, ChevronRight } from "lucide-react";
import { Picker } from "../requirements/Picker";
import { code } from "../requirements/model";
import { canTest, type StageProps } from "../stage";
import { Coverage } from "./Coverage";
import { schemas, validateEntry, type Row } from "./catalog";
import "./repository.css";

export function Repository(props: StageProps) {
  return props.page === "Coverage" ? (
    <Coverage {...props} />
  ) : (
    <Records {...props} />
  );
}
const caseName = (id: number) => "TC-" + String(id).padStart(3, "0");
function Records({
  w: { state: s },
  page,
  busy,
  temporary,
  act,
  go,
  writing,
  role,
}: StageProps) {
  const spec = schemas[page];
  const { section } = spec;
  const statusLabel =
    (
      {
        scripts: "Framework",
        suites: "Suite type",
        endpoints: "Protocol",
        configuration: "Tier",
        devices: "Platform",
      } as Record<string, string>
    )[section] ?? "Status";
  const procedures = section === "caseDetails";
  const rows = s.catalog?.[section] ?? [];
  const environments = s.catalog?.configuration ?? [];
  const [query, search] = useState("");
  const [draft, edit] = useState<Row>();
  const [deleting, remove] = useState(false);
  const [filter, find] = useState("");
  const prefix = useId();
  const active = s.requirements.filter((r) => !r.archived);
  const frozen =
    !canTest(role) ||
    (role !== "personal" &&
      s.approved &&
      ["scenarios", "suites", "datasets", "scripts", "caseDetails"].includes(
        section,
      ));
  const disabled = busy || frozen;
  const creating = !draft?.id;
  const selected = new Set(draft?.cases?.split(",").filter(Boolean));
  const issue = draft && validateEntry(spec, draft, creating);
  const limited = rows.length >= 200;
  const records: Row[] = procedures
    ? s.cases.map((c) => ({
        ...rows.find((row) => row.id === String(c.id)),
        id: String(c.id),
        title: c.title,
        req: String(c.req),
        key: c.key,
        gate: c.gate,
        expected: c.expected,
      }))
    : rows;
  const describe = (r: Row) =>
    [
      procedures && caseName(Number(r.id)),
      r.req && code(Number(r.req)),
      r.gate,
      spec.statuses && r.owner,
      r.environment && environments.find((e) => e.id === r.environment)?.title,
      r.cases && r.cases.split(",").length + " cases",
    ]
      .filter(Boolean)
      .join(" · ");
  const showing = records.filter((r) =>
    [...Object.values(r), describe(r)].some((v) =>
      v.toLowerCase().includes(query.trim().toLowerCase()),
    ),
  );
  useEffect(() => writing(!!draft && !frozen), [!!draft, frozen, writing]);
  function open(r?: Row) {
    remove(false);
    find("");
    edit(
      r ??
        (procedures
          ? {
              req: active.length === 1 ? String(active[0].id) : "",
              gate: "optional",
            }
          : {}),
    );
  }
  function update(key: string, v: string) {
    remove(false);
    edit({ ...draft, [key]: v });
  }
  async function commit(deletion = false) {
    if (!draft || disabled || (!deletion && issue)) return;
    const clean = Object.fromEntries(
      Object.entries(draft).map(([k, v]) => [k, v.trim()]),
    );
    if (procedures && !deletion)
      clean.notes = clean.notes
        .split(/\r?\n/)
        .filter((line) => line.trim())
        .join("\n");
    let ok = false;
    if (procedures && creating) {
      ok = await act("case", {
        title: clean.title,
        req: Number(clean.req),
        key: clean.key || crypto.randomUUID(),
        gate: clean.gate,
        expected: clean.expected,
        steps: clean.notes,
        preconditions: clean.value ?? "",
      });
    } else {
      const entry: Row = procedures
        ? {
            id: clean.id,
            title: clean.title,
            notes: clean.notes,
            value: clean.value ?? "",
          }
        : { ...clean, id: clean.id || crypto.randomUUID() };
      const next = rows.filter((r) => r.id !== entry.id);
      if (!deletion) next.push(entry);
      ok = await act("catalog", { section, rows: next });
    }
    if (ok) {
      edit(undefined);
      search("");
      remove(false);
    }
  }
  function field(
    key: string,
    label: string,
    multi = false,
    required = false,
    readonly = false,
    hint?: string,
  ) {
    const id = prefix + key;
    const control = {
      id,
      required,
      readOnly: readonly || frozen,
      disabled: busy,
      value: draft?.[key] ?? "",
      onChange: (
        e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>,
      ) => update(key, e.target.value),
      placeholder: hint,
    };
    return (
      <div className={multi ? "planWide" : ""}>
        <label htmlFor={id}>
          {label}
          {required && <span aria-hidden="true"> *</span>}
        </label>
        {multi ? <textarea {...control} rows={3} /> : <input {...control} />}
      </div>
    );
  }
  const select = (
    key: string,
    label: string,
    options: string[],
    display?: (v: string) => string,
    required = false,
  ) => (
    <div>
      <label>
        {label}
        {required && <span aria-hidden="true"> *</span>}
      </label>
      <Picker
        label={label}
        options={options}
        value={draft?.[key] ?? ""}
        onChange={(v) => update(key, v)}
        display={display}
        disabled={disabled || (procedures && !creating)}
        clear={!required}
        searchable={options.length > 6}
      />
    </div>
  );
  const unavailable =
    (procedures && !active.length) || (section === "suites" && !s.cases.length);
  return (
    <div className="repo">
      <div className="reqHeader">
        <h1>
          {page} <small>{records.length}</small>
        </h1>
        {!draft && !frozen && !unavailable && (
          <button
            className="primary"
            disabled={busy || limited}
            onClick={() => open()}
          >
            <Plus />
            Add {spec.noun}
          </button>
        )}
      </div>
      <div className="contextLine">
        Revision {s.revision}
        {temporary ? " · Session only" : ""}
        {frozen ? " · Read only" : ""}
        {limited ? " · 200 record limit reached" : ""}
      </div>
      <p>{spec.description}</p>
      {(section === "tools" || section === "scripts") && (
        <button onClick={() => go("Integrations")}>
          Configure project integrations →
        </button>
      )}
      {draft && (
        <SideEditor
          title={creating ? "Add " + spec.noun : page}
          busy={busy}
          close={() => edit(undefined)}
        >
          <form
            className="planEdit"
            onSubmit={(e) => {
              e.preventDefault();
              if (!deleting) void commit();
            }}
          >
            <div className="planFields">
              {field("title", spec.title, false, true, procedures && !creating)}
              {(procedures || section === "scenarios") &&
                select(
                  "req",
                  "Requirement",
                  active.map((r) => String(r.id)),
                  (v) =>
                    code(Number(v)) +
                    " · " +
                    (s.requirements.find((r) => String(r.id) === v)?.title ??
                      "Unavailable"),
                  procedures,
                )}
              {procedures ? (
                <>
                  {select(
                    "gate",
                    "Gate",
                    ["optional", "mandatory", "latency"],
                    undefined,
                    true,
                  )}
                  {field(
                    "key",
                    "Mapping key",
                    false,
                    false,
                    !creating,
                    "Generated when empty",
                  )}
                </>
              ) : (
                <>
                  {field("owner", "Owner")}
                  {spec.statuses &&
                    select("status", statusLabel, spec.statuses)}
                  {spec.environment &&
                    select(
                      "environment",
                      "Environment",
                      environments.map((e) => e.id),
                      (id) =>
                        environments.find((e) => e.id === id)?.title ??
                        "Unavailable",
                    )}
                  {spec.reference && field("reference", spec.reference)}
                </>
              )}
              {spec.value &&
                field(
                  "value",
                  spec.value,
                  procedures,
                  section === "variables" || section === "endpoints",
                )}
              {procedures ? (
                <TestSteps
                  value={draft.notes ?? ""}
                  disabled={disabled}
                  onChange={(v) => update("notes", v)}
                />
              ) : (
                field("notes", spec.notes, true, true)
              )}
              {procedures &&
                field("expected", "Expected result", true, true, !creating)}
              {procedures && !creating && (
                <small className="planWide">
                  Case identity, mapping and expected result are preserved for
                  historical evidence. Edit the steps and preconditions here.
                </small>
              )}
              {spec.cases && (
                <fieldset className="planWide">
                  <legend>
                    Test cases{section === "suites" ? " *" : ""} ·{" "}
                    {selected.size} selected
                  </legend>
                  <input
                    type="search"
                    aria-label="Find test cases"
                    placeholder="Search cases…"
                    value={filter}
                    onChange={(e) => find(e.target.value)}
                  />
                  <div className="repoChecks">
                    {s.cases
                      .filter((c) =>
                        (caseName(c.id) + " " + c.title)
                          .toLowerCase()
                          .includes(filter.toLowerCase()),
                      )
                      .map((c) => (
                        <label key={c.id}>
                          <input
                            type="checkbox"
                            disabled={disabled}
                            checked={selected.has(String(c.id))}
                            onChange={(e) => {
                              if (e.target.checked) selected.add(String(c.id));
                              else selected.delete(String(c.id));
                              update("cases", [...selected].join(","));
                            }}
                          />
                          {caseName(c.id)} · {c.title}
                        </label>
                      ))}
                  </div>
                  {!s.cases.length && (
                    <small>No cases yet. You can add links later.</small>
                  )}
                </fieldset>
              )}
            </div>
            <footer>
              {!creating && !frozen && !procedures && (
                <button
                  type="button"
                  className="planDelete"
                  disabled={busy}
                  onClick={() => (deleting ? void commit(true) : remove(true))}
                >
                  {deleting ? "Confirm deletion" : "Delete"}
                </button>
              )}
              <small role="status">
                {deleting ? "Remove this record?" : !frozen && issue}
              </small>
              <button
                type="button"
                disabled={busy}
                onClick={() => edit(undefined)}
              >
                {frozen ? "Close" : "Cancel"}
              </button>
              {!frozen && !deleting && (
                <button className="primary" disabled={busy || !!issue}>
                  {procedures
                    ? creating
                      ? "Create test case"
                      : "Save procedure"
                    : "Save " + spec.noun}
                </button>
              )}
            </footer>
          </form>
        </SideEditor>
      )}
      {unavailable && !frozen && (
        <button onClick={() => go(procedures ? "Details" : "Test Cases")}>
          {procedures
            ? "Create a requirement first"
            : "Create a test case first"}{" "}
          →
        </button>
      )}
      {records.length > 0 && (
        <label className="reqSearch">
          <Search />
          <input
            type="search"
            aria-label={"Search " + page}
            value={query}
            onChange={(e) => search(e.target.value)}
            placeholder={"Search " + page.toLowerCase() + "…"}
          />
        </label>
      )}
      <div className="stageCard recordCard">
        {showing.length > 0 && (
          <div className="recordLine recordHead">
            <span>{spec.title}</span>
            <span>Details</span>
            <span>{spec.statuses ? statusLabel : "Owner"}</span>
          </div>
        )}
        {showing.map((row) => (
          <button
            className="recordLine"
            disabled={busy || !!draft}
            key={row.id}
            onClick={() => open(row)}
          >
            <strong>{row.title}</strong>
            <span className="recordDetail" title={describe(row) || row.notes}>
              {describe(row) || row.notes || "—"}
            </span>
            <span
              className={
                row.status && statusLabel === "Status"
                  ? "recordStatus"
                  : undefined
              }
              data-result={row.status}
            >
              {(spec.statuses ? row.status : row.owner) || "—"}
            </span>
            <ChevronRight />
          </button>
        ))}
        {!showing.length && !unavailable && (
          <p className="planEmpty">
            {query ? "No matching entries." : "No entries yet."}
          </p>
        )}
      </div>{" "}
    </div>
  );
}
