import { RecordEmpty } from "../Records";
import { TestSteps } from "./TestSteps";
import { SideEditor } from "../SideEditor";
import { useEffect, useState, useId } from "react";
import { ArrowDown, ArrowUp, Plus, Search, ChevronRight } from "lucide-react";
import { Picker } from "../requirements/Picker";
import { code } from "../requirements/model";
import { canTest, type StageProps } from "../stage";
import { AutomationTools } from "./AutomationTools";
import { CaseRepository } from "./CaseRepository";
import { Coverage } from "./Coverage";
import { datasetWarnings, scenarioFlows, schemas, splitRefs, suiteOrders, validateEntry, type Row } from "./catalog";
import { durationLabel, regressionCases, scenarioTests, suiteCases, type ScenarioTestDraft } from "./developmentTools";
import { SuiteRun } from "./SuiteRun";
import { EnvironmentTools } from "../environment/EnvironmentTools";
import { envName, likelySecret } from "../environment/tools";
import "./repository.css";

export function Repository(props: StageProps) {
  if (props.page === "Test Cases") return <CaseRepository {...props} />;
  if (props.page === "Automation Scripts") return <><Records {...props} /><AutomationTools {...props} /></>;
  return props.page === "Coverage" ? (
    <Coverage {...props} />
  ) : (
    <><Records {...props} /><EnvironmentTools {...props} /></>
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
  const [batch, setBatch] = useState<ScenarioTestDraft[]>();
  const [run, setRun] = useState<{ name: string; ids: number[] }>();
  const prefix = useId();
  const active = s.requirements.filter((r) => !r.archived);
  const frozen =
    !canTest(role) ||
    (role !== "personal" &&
      s.approved &&
      ["scenarios", "suites", "datasets", "scripts", "caseDetails", "sharedSteps"].includes(
        section,
      ));
  const disabled = busy || frozen;
  const creating = !draft?.id;
  const selected = new Set(splitRefs(draft?.cases));
  const requirement = active.find((r) => r.id === Number(draft?.req));
  const criterion = requirement?.criteria?.find((ac) => ac.id === Number(draft?.criterion));
  const saved = rows.find((row) => row.id === draft?.id);
  const canCreateFromScenario = !!(saved && requirement && saved.req === draft?.req &&
    (saved.criterion || "") === (draft?.criterion || ""));
  const regression = section === "suites" ? regressionCases(s.cases, active, s.attempts) : [];
  const suite = section === "suites" && draft ? suiteCases(draft, s.cases, regression) : [];
  const dynamic = !!splitRefs(draft?.filterTags).length || draft?.changedOnly === "true";
  const pii = section === "datasets" && draft && datasetWarnings(draft).possiblePii;
  const inheritedCases = section === "datasets" && draft?.id ? new Set(s.cases
    .filter((test) => test.datasetIds?.includes(draft.id))
    .map((test) => String(test.id))) : new Set<string>();
  const changedVariable = section === "variables" && draft && (
    !saved || ["title", "value", "notes"].some(key => (draft[key] ?? "").trim() !== (saved[key] ?? "").trim())
  );
  const variableIssue = draft && changedVariable && (
    !envName(draft.title.trim()) ? "Enter a valid environment variable name."
      : likelySecret(draft) ? "Replace the credential with an environment variable reference such as env.PROBEM_TEST_TOKEN."
        : undefined
  );
  const issue = draft && (validateEntry(spec, draft, creating) || variableIssue);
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
      procedures && s.cases.find(c => String(c.id) === r.id)?.needsRetest && "Needs retest",
      r.req && code(Number(r.req)),
      r.gate,
      r.flow,
      r.criterion && "AC-" + r.criterion.padStart(3, "0"),
      spec.statuses && r.owner,
      r.environment && environments.find((e) => e.id === r.environment)?.title,
      section === "suites" ? describeSuite(r)
        : section === "datasets" ? (new Set([...splitRefs(r.cases), ...s.cases
          .filter((test) => test.datasetIds?.includes(r.id)).map((test) => String(test.id))])).size + " linked cases"
        : r.cases && splitRefs(r.cases).length + " cases",
    ]
      .filter(Boolean)
      .join(" · ");
  function describeSuite(row: Row) {
    const cases = suiteCases(row, s.cases, regression);
    return cases.length + " cases · " + durationLabel(cases) +
      (row.filterTags || row.changedOnly === "true" ? " · Dynamic" : "");
  }
  const showing = records.filter((r) =>
    [...Object.values(r), describe(r)].some((v) =>
      v.toLowerCase().includes(query.trim().toLowerCase()),
    ),
  );
  useEffect(() => writing((!!draft && !frozen) || !!run), [!!draft, frozen, !!run, writing]);
  function open(r?: Row) {
    remove(false);
    find("");
    setBatch(undefined);
    edit(
      r ??
        (procedures
          ? {
              req: active.length === 1 ? String(active[0].id) : "",
              gate: "optional",
            }
          : section === "scenarios" ? { flow: "Positive", status: "Draft" }
          : section === "datasets" ? { status: "Draft" }
          : {}),
    );
  }
  function update(key: string, v: string) {
    remove(false);
    if (section === "scenarios" && key === "req") {
      edit({ ...draft, req: v, criterion: "" });
    } else edit({ ...draft, [key]: v });
    setBatch(undefined);
  }
  function fromCriterion() {
    if (!draft || !requirement || !criterion) return;
    edit({
      ...draft,
      title: draft.title?.trim() || requirement.title + " · AC-" + String(criterion.id).padStart(3, "0"),
      value: criterion.given || draft.value || "",
      notes: criterion.format === "Gherkin"
        ? [criterion.when && "When " + criterion.when, criterion.then && "Then " + criterion.then].filter(Boolean).join("\n")
        : criterion.text,
    });
    setBatch(undefined);
  }
  function prepareBatch() {
    if (!draft?.id || !canCreateFromScenario) return;
    const basic = { id: crypto.randomUUID(), title: draft.title, steps: "", expected: "", preconditions: draft.value ?? "" };
    setBatch(criterion ? scenarioTests(draft.title, criterion) : [basic]);
  }
  async function createBatch() {
    if (!batch?.length || !draft?.id || !requirement || disabled) return;
    const result = await act("case_batch", { scenarioId: draft.id, rows: batch.map((test) => ({
      title: test.title.trim(), key: test.id, req: requirement.id,
      gate: "optional", testType: "functional", expected: test.expected.trim(),
      steps: test.steps.trim(), preconditions: test.preconditions.trim(),
      ...(criterion ? { criterionIds: [criterion.id] } : {}), review: "Draft",
    })) });
    if (result) {
      setBatch(undefined);
      edit(undefined);
    }
  }
  function moveCase(index: number, direction: number) {
    const next = [...selected];
    [next[index], next[index + direction]] = [next[index + direction], next[index]];
    update("cases", next.join(","));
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
  const unavailable = procedures && !active.length;
  return (
    <div className="repo">
      <div className="reqHeader">
        <h1>
          {page} <small>{records.length}</small>
        </h1>
        {!draft && !frozen && !unavailable && records.length > 0 && (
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
      {section === "suites" && !!regression.length && !draft && !run && (
        <div className="repoSupplement">
          <small>{regression.length} regression candidates from changed requirements or cases needing retest.</small>
          {!frozen && <button type="button" disabled={busy || limited} onClick={() => {
            open({ title: "Regression · Changed requirements", notes: "Review requirement and acceptance criteria changes.", status: "Regression", changedOnly: "true", orderBy: "Priority" });
          }}>Draft regression suite</button>}
        </div>
      )}
      {run && <SuiteRun {...run} state={s} act={act} go={go} busy={busy} close={() => setRun(undefined)} canRecord={canTest(role)} />}
      {(section === "tools" || section === "scripts") && (
        <button onClick={() => go("Tools & Integrations")}>
          Open Tools &amp; Integrations →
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
              {section === "scenarios" && <>
                {select("flow", "Flow type", scenarioFlows)}
                {select("criterion", "Acceptance criterion", requirement?.criteria?.map((ac) => String(ac.id)) ?? [],
                  (id) => {
                    const ac = requirement?.criteria?.find((row) => String(row.id) === id);
                    return "AC-" + id.padStart(3, "0") + (ac ? " · " + (ac.format === "Gherkin" ? ac.then : ac.text) : "");
                  })}
                {!!criterion && <button type="button" disabled={disabled} onClick={fromCriterion}>Use AC as scenario draft</button>}
              </>}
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
              {section === "variables" && <small className="planWide">
                Store the source or a reference such as env.PROBEM_TEST_TOKEN.
              </small>}
              {section === "datasets" && <>
                {field("secretEnv", "Secret environment variable names", false, false, false, "QA_USERNAME, QA_PASSWORD")}
                <small className="planWide">Use synthetic or masked data. Store variable names or references such as ${"{QA_PASSWORD}"}.</small>
                {pii && <p className="planWide" role="status">Possible personal data detected. Replace it with a synthetic or masked value before saving.</p>}
              </>}
              {section === "suites" && <>
                {field("filterTags", "Required tags", false, false, false, "smoke, checkout")}
                {select("orderBy", "Dynamic ordering", suiteOrders)}
                <label className="repoInlineCheck">
                  <input type="checkbox" disabled={disabled} checked={draft.changedOnly === "true"}
                    onChange={(event) => update("changedOnly", event.target.checked ? "true" : "")} />Only changed requirements or retest cases
                </label>
                <small className="planWide">
                  {suite.length} {suite.length === 1 ? "case" : "cases"} · {durationLabel(suite)}
                  {dynamic ? " · Membership is recomputed when opened." : " · Static execution order follows the list below."}
                </small>
                {suite.length > 0 && <ol className="planWide repoSuiteOrder">
                  {suite.map((test, index) => <li key={test.id}>
                    <div><span>{caseName(test.id)} · {test.title}</span>
                      {!dynamic && <>
                        <button type="button" disabled={disabled || index === 0} aria-label={"Move " + caseName(test.id) + " earlier"} onClick={() => moveCase(index, -1)}><ArrowUp /></button>
                        <button type="button" disabled={disabled || index === suite.length - 1} aria-label={"Move " + caseName(test.id) + " later"} onClick={() => moveCase(index, 1)}><ArrowDown /></button>
                      </>}
                    </div>
                  </li>)}
                </ol>}
              </>}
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
              {spec.cases && !(section === "suites" && dynamic) && (
                <fieldset className="planWide">
                  <legend>
                    {section === "dependencies" ? "Affected test cases" : "Test cases"}{section === "suites" ? " *" : ""} ·{" "}
                    {new Set([...selected, ...inheritedCases]).size} selected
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
                            disabled={disabled || inheritedCases.has(String(c.id))}
                            checked={selected.has(String(c.id)) || inheritedCases.has(String(c.id))}
                            onChange={(e) => {
                              if (e.target.checked) selected.add(String(c.id));
                              else selected.delete(String(c.id));
                              update("cases", [...selected].join(","));
                            }}
                          />
                          {caseName(c.id)} · {c.title}{inheritedCases.has(String(c.id)) && " · Linked from case"}
                        </label>
                      ))}
                  </div>
                  {!s.cases.length && (
                    <small>No cases yet. You can add links later.</small>
                  )}
                </fieldset>
              )}
            </div>
            {section === "scenarios" && !!draft.id && !disabled && (
              <fieldset className="repoScenarioBatch">
                <legend>Test cases from this scenario</legend>
                {canCreateFromScenario
                  ? (!batch && <button type="button" onClick={prepareBatch}>Prepare test cases</button>)
                  : <small>Save the requirement and acceptance criterion link before generating tests.</small>}
                {!!batch && <>
                  {batch.map((test, index) => <div className="repoBatchRow" key={test.id}>
                    {(["title", "preconditions", "steps", "expected"] as const).map((key) => (
                      <label key={key}>{({ title: "Title", preconditions: "Preconditions", steps: "Steps", expected: "Expected result" })[key]} {index + 1}
                        <textarea rows={key === "title" ? 1 : 2} value={test[key]} onChange={(event) => {
                          const value = event.target.value;
                          setBatch((rows) => rows?.map((row) => row.id === test.id ? { ...row, [key]: value } : row));
                        }} />
                      </label>
                    ))}
                    <button type="button" onClick={() => setBatch((rows) => rows?.filter((row) => row.id !== test.id))}>Remove case {index + 1}</button>
                  </div>)}
                  <div className="repoSupplement">
                    <button type="button" disabled={batch.length >= 50} onClick={() => setBatch([
                      ...batch, { id: crypto.randomUUID(), title: draft.title + " · Variant " + (batch.length + 1), steps: "", expected: "", preconditions: draft.value || "" },
                    ])}>Add variant</button>
                    <button className="primary" type="button" disabled={!batch.length || batch.some((test) =>
                      !test.title.trim() || !test.steps.trim() || !test.expected.trim() ||
                      Object.values(test).some((value) => new TextEncoder().encode(value).length > 4096))}
                      onClick={() => void createBatch()}>Create {batch.length} linked test cases</button>
                  </div>
                </>}
              </fieldset>
            )}
            <footer>
              {section === "suites" && saved && canTest(role) && suiteCases(saved, s.cases, regression).length > 0 && (
                <button type="button" disabled={busy} onClick={() => {
                  setRun({ name: saved.title, ids: suiteCases(saved, s.cases, regression).map((test) => test.id) });
                  edit(undefined);
                }}>Run saved suite</button>
              )}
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
      <div className="stageCard recordCard scrollRegion" role="region" aria-label={spec.title + " results"} tabIndex={0}>
        {showing.length > 0 && (
          <div className="recordLine recordHead scrollHeader">
            <span>{spec.title}</span>
            <span>Details</span>
            <span>{spec.statuses ? statusLabel : "Owner"}</span>
          </div>
        )}
        {showing.map((row) => (
          <button
            className="recordLine"
            disabled={busy || !!draft || !!run}
            key={row.id}
            onClick={() => open(row)}
          >
            <strong>{row.title}{section === "scenarios" && !splitRefs(row.cases).length &&
              <small className="repoGap">No linked test cases</small>}</strong>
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
          <RecordEmpty
            noun={spec.noun}
            onClear={query.trim() ? () => search("") : undefined}
            onAdd={!draft && !frozen && !unavailable ? () => open() : undefined}
            disabled={busy || limited || !!run}
          />
        )}
      </div>{" "}
    </div>
  );
}
