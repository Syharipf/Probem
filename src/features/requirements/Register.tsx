import { hosted, useLiveVersion } from "../../hosted";
import { adapters } from "../execution/adapters";
import { StageDownloads } from "../StageDownloads";
import { Overview } from "../Overview";
import { StageHost, isStagePage } from "../StageHost";
import { AccountMenu } from "../AccountMenu";
import type { Payload, Session } from "../../workspace";
import { PlanPage, type Draft } from "../planning/PlanPage";
import { sectionFor, sections, type PlanSection } from "../planning/sections";
import { ScopeEditor } from "../planning/ScopeEditor";
import { Traceability } from "./Traceability";
import { Clarifications } from "./Clarifications";
import { Testability } from "./Testability";
import { Risks } from "./Risks";
import { Acceptance } from "./Acceptance";
import { Picker } from "./Picker";
import { useCallback, useState, useMemo, useRef, useEffect } from "react";
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  ChartNoAxesCombined,
  Download,
  FilePlus2,
  Paperclip,
  Plus,
  Search,
  Upload,
  X,
} from "lucide-react";
import {
  kinds,
  priorities,
  statuses,
  type Requirement,
  type RequirementFields,
} from "../../workspace";
import {
  code,
  compare,
  dateLabel,
  fields,
  validate,
  type SortKey,
  type AnalysisPatch,
  type BulkChange,
  type Store,
  type RecordSet,
} from "./model";
import { Insights } from "./Insights";
import { Editor } from "./Editor";

type Edit = { id?: number; draft: RequirementFields };
type Props = {
  report?: string;
  setReport: (stage?: string) => void;
  go: (page: string) => void;
  view?: string;
  showDetails: () => void;
  store: Store;
  project: string;
  session?: Session;
  changeSession: (session?: Session) => void;
  accountSlot: HTMLDivElement | null;
  projectId?: string;
  guard: (dirty: boolean) => void;
};
const columns: [SortKey, string][] = [
  ["id", "ID"],
  ["title", "Title"],
  ["kind", "Type"],
  ["module", "Module"],
  ["priority", "Priority"],
  ["status", "Status"],
  ["feature", "Feature"],
  ["updatedAt", "Updated"],
];
export function Register({
  report,
  setReport,
  go,
  view,
  showDetails,
  store,
  project,
  accountSlot,
  projectId,
  session,
  changeSession,
  guard,
}: Props) {
  const [data, setData] = useState<RecordSet>();
  const [focusRequirement, focus] = useState<number>();
  const criteria = view === "Acceptance Criteria";
  const projectRisks = view === "Risk Register";
  const risks = view === "Risks" || projectRisks;
  const [criterionDraft, writing] = useState(false);
  const [riskDraft, writingRisk] = useState(false);
  const testability = view === "Testability";
  const [assessmentDraft, writingAssessment] = useState(false);
  const projectQuestions = view === "Open Questions";
  const clarifications = view === "Clarifications" || projectQuestions;
  const trace = view === "Traceability";
  const [caseDraft, writingCase] = useState(false);
  const [questionDraft, writingQuestion] = useState(false);
  const section = sectionFor(view);
  const [drafts, setDrafts] = useState<Partial<Record<PlanSection, Draft>>>({});
  const editingPlans = (Object.keys(drafts) as PlanSection[]).filter((key) => {
    const draft = drafts[key];
    return draft && JSON.stringify(draft.row) !== JSON.stringify(draft.initial);
  });
  const planning = view === "Scope & Objectives";
  const [scopeDraft, setScopeDraft] = useState<RecordSet["scope"]>();
  const [stageDrafts, setStageDrafts] = useState<string[]>([]);
  const mark = useCallback(
    (page: string, dirty: boolean) =>
      setStageDrafts((old) =>
        old.includes(page) === dirty
          ? old
          : dirty
            ? [...old, page]
            : old.filter((v) => v !== page),
      ),
    [],
  );
  const stagePage = isStagePage(view);
  // Retain the last local run across menu changes without saving its output to disk.
  const mountedPages = new Set(stageDrafts);
  if (stagePage && view) mountedPages.add(view);
  if (store.file && store.role === "personal")
    mountedPages.add("Project Scripts");
  const [preferredRunner, preferRunner] = useState<string>();
  useEffect(() => {
    if (view && adapters[view]?.profile) preferRunner(view);
  }, [view]);
  const overview = view === "Overview";
  const existingDraft =
    editingPlans.length > 0 ||
    !!scopeDraft ||
    criterionDraft ||
    riskDraft ||
    assessmentDraft ||
    questionDraft ||
    caseDraft;
  const pendingDraft = existingDraft || stageDrafts.length > 0;
  const [query, search] = useState("");
  const [status, filterStatus] = useState("");
  const [priority, filterPriority] = useState("");
  const [kind, filterKind] = useState("");
  const [archived, archiveView] = useState(false);
  const [sort, order] = useState<{ key: SortKey; direction: number }>({
    key: "id",
    direction: -1,
  });
  const [selection, select] = useState<number[]>([]);
  const [editing, setEditing] = useState<Edit>();
  const [error, fail] = useState("");
  const [lastExport, setLastExport] = useState("");
  const [message, notify] = useState("");
  const [busy, wait] = useState(false);
  const [charts, showCharts] = useState(true);
  const [pendingImport, preview] = useState<RequirementFields[]>();
  const [discard, confirmDiscard] = useState(false);
  const saving = useRef(false);
  useEffect(() => {
    if (!message) return;
    const timeout = window.setTimeout(() => notify(""), 3200);
    return () => window.clearTimeout(timeout);
  }, [message]);
  useEffect(() => {
    let active = true;
    store
      .read()
      .then((next) => {
        if (active) setData(next);
      })
      .catch((e) => {
        if (active) fail(String(e));
      });
    return () => {
      active = false;
    };
  }, [store]);
  // Keep waiver expiry independent of which sidebar page is currently mounted.
  useEffect(() => {
    const state = data?.workspace.state;
    if (!state || !state.waivers.length || busy || error) return;
    const expiry = Math.min(
      ...state.waivers
        .map((w) => Date.parse(w.expires))
        .filter((t) => t >= (data?.readAt ?? Date.now())),
    );
    if (!Number.isFinite(expiry)) return;
    const timer = window.setTimeout(
      () => void command("read"),
      Math.min(2147483647, Math.max(0, expiry - Date.now() + 100)),
    );
    return () => window.clearTimeout(timer);
  }, [data, busy, error]);
  const all = data?.items ?? [];
  const record = all.find((r) => r.id === editing?.id);
  const dirty =
    !!editing &&
    JSON.stringify(editing.draft) !== JSON.stringify(fields(record));
  useEffect(() => {
    guard(dirty || busy || pendingDraft);
    return () => guard(false);
  }, [dirty, busy, guard, pendingDraft]);
  const rows = useMemo(() => {
    const term = query.toLowerCase().trim();
    return all
      .filter(
        (r) =>
          !!r.archived === archived &&
          (!status || r.status === status) &&
          (!priority || r.priority === priority) &&
          (!kind || r.kind === kind) &&
          (!term ||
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
            ].some((v) => v?.toLowerCase().includes(term))),
      )
      .sort((a, b) => compare(a, b, sort.key) * sort.direction);
  }, [all, query, status, priority, kind, archived, sort]);
  const selected = rows
    .filter((r) => selection.includes(r.id))
    .map((r) => r.id);
  const checked = selected.length === rows.length && !!rows.length;
  const mutable = data && !data.locked;
  const blocked = busy || dirty;
  function reset() {
    search("");
    filterKind("");
    filterPriority("");
    filterStatus("");
    select([]);
  }
  function open(r?: Requirement) {
    if (blocked) return;
    if (r) focus(r.id);
    setEditing({ id: r?.id, draft: fields(r) });
    fail("");
    notify("");
    confirmDiscard(false);
  }
  function close() {
    if (dirty && !discard) {
      confirmDiscard(true);
      return;
    }
    setEditing(undefined);
    confirmDiscard(false);
    fail("");
  }
  async function run(action: () => Promise<void>) {
    if (saving.current) return false;
    saving.current = true;
    wait(true);
    fail("");
    notify("");
    try {
      await action();
      return true;
    } catch (e) {
      fail(String(e));
      return false;
    } finally {
      wait(false);
      saving.current = false;
    }
  }
  async function save() {
    if (!editing || !dirty || !mutable || validate(editing.draft)) return;
    await run(async () => {
      const id = await store.save(editing.draft, editing.id);
      // A successful insert must never leave the form bound to the saved record.
      if (!editing.id) setEditing({ draft: fields() });
      const next = await refreshSaved();
      const saved = next.items.find((r) => r.id === id);
      if (!saved)
        throw new Error("Saved record unavailable. Refresh the project.");
      setData(next);
      setEditing((previous) =>
        previous?.draft === editing.draft
          ? { id, draft: fields(saved) }
          : previous,
      );
      if (!editing.id) {
        focus(id);
        archiveView(false);
        reset();
        notify(code(id) + " created");
      }
    });
  }
  function bulk(change: BulkChange) {
    if (!selected.length || blocked || (pendingDraft && change.archived))
      return;
    void run(async () => {
      await store.bulk(selected, change);
      setData(await store.read());
      setEditing(undefined);
      select([]);
      notify(selected.length + " updated");
    });
  }
  async function pickImport() {
    const rows = await store.file?.<RequirementFields[]>(
      "import_requirements_file",
    );
    if (rows?.length) preview(rows);
  }
  async function confirmImport() {
    if (!pendingImport || !store.importRows) return;
    await store.importRows(pendingImport);
    preview(undefined);
    setData(await store.read());
    reset();
    archiveView(false);
    setEditing(undefined);
    notify(pendingImport.length + " imported");
  }
  function exportFile(format: string) {
    if (!format) return;
    void run(async () => {
      const result = await store.file?.<string>("export_requirements_file", {
        format,
        ids: selected.length ? selected : rows.map((r) => r.id),
      });
      if (result) notify(result);
    });
  }
  async function refreshSaved() {
    try {
      return await store.read();
    } catch {
      throw new Error(
        "Saved locally. Refresh failed. Retry to sync the latest data.",
      );
    }
  }
  function updateAnalysis(id: number, patch: AnalysisPatch) {
    return run(async () => {
      const link = drafts.mitigation?.row.risk;
      if (
        "risks" in patch &&
        link?.startsWith(id + ":") &&
        !patch.risks.some((r) => link === id + ":" + r.id)
      )
        throw new Error(
          "Unlink this risk from the draft in Risk Mitigation first.",
        );
      await store.updateAnalysis(id, patch);
      setData(await refreshSaved());
    });
  }
  async function command(op: string, payload: Payload = {}) {
    if (op === "cancel") {
      try {
        notify(await store.command(op, payload));
        return true;
      } catch (e) {
        fail(String(e));
        return false;
      }
    }
    if (["restore", "revise"].includes(op) && (dirty || pendingDraft)) {
      fail("Save or discard changes before changing revisions.");
      return false;
    }
    let cancelled = false;
    const ok = await run(async () => {
      if (op === "read") {
        setData(await store.read());
        return;
      }
      const result = await store.command(op, payload);
      cancelled = result === "Import cancelled";
      if (!cancelled) {
        setData(await refreshSaved());
        if (op === "restore" || op === "revise") {
          setEditing(undefined);
          reset();
          setDrafts({});
          focus(undefined);
        }
      }
      if (op === "export") setLastExport(result);
      else notify(result);
    });
    return ok && !cancelled;
  }
  const remoteVersion = useLiveVersion(session?.token, store.file);
  const behind =
    remoteVersion !== undefined && data && remoteVersion > (data.version ?? 0);
  useEffect(() => {
    if (behind && !busy && !editing && !pendingDraft && !error)
      void command("read");
  }, [behind, busy, editing, pendingDraft, error, remoteVersion]);
  if (!data) return <div role="status">{error || "Loading requirements…"}</div>;
  const shared = {
    items: all,
    selected: focusRequirement,
    select: focus,
    locked: !mutable,
    temporary: !hosted && !store.file,
    busy,
    showDetails,
    error,
  };
  return (
    <>
      {hosted && remoteVersion === undefined && (
        <p role="status">
          Connecting to the workspace… Reload to sign in again if your session
          expired.
        </p>
      )}
      {behind && error && !editing && !pendingDraft && (
        <button disabled={busy} onClick={() => void command("read")}>
          Reload latest version
        </button>
      )}
      {behind && (editing || pendingDraft) && (
        <p role="status">
          New changes available. Copy your draft before closing the editor to
          load the latest version.
        </p>
      )}
      {accountSlot && (
        <AccountMenu
          slot={accountSlot}
          project={project}
          projectId={projectId}
          session={session}
          request={store.accounts ?? store.file}
          change={changeSession}
          disabled={blocked || pendingDraft}
        />
      )}
      {[...mountedPages].map((page) => (
        <StageHost
          file={hosted && page === "MCP" ? store.accounts : store.file}
          images={store.images}
          preferredRunner={preferredRunner}
          runner={store.runner}
          key={page}
          page={page}
          visible={page === view}
          w={data.workspace}
          busy={busy}
          temporary={!hosted && !store.file}
          role={store.role}
          act={command}
          go={go}
          mark={mark}
          guarded={
            dirty || existingDraft || stageDrafts.some((v) => v !== page)
          }
          error={error}
          message={message}
          exportPath={page === "Reports" ? lastExport : ""}
          dismissExport={() => setLastExport("")}
        />
      ))}
      {report && (
        <StageDownloads
          initialStage={report}
          close={() => setReport()}
          project={project}
          workspace={data.workspace}
          dirty={dirty || pendingDraft || busy}
          download={
            store.file
              ? (filename, contents) =>
                  store.file!<string>("download_stage", { filename, contents })
              : undefined
          }
        />
      )}
      {overview && (
        <Overview
          viewer={store.role === "viewer"}
          onDownload={() => setReport("All stages")}
          workspace={data.workspace}
          go={go}
          project={project}
          temporary={!hosted && !store.file}
        />
      )}
      <div hidden={!criteria} className="register">
        <Acceptance
          {...shared}
          writing={writing}
          save={(id, criteria) => updateAnalysis(id, { criteria })}
        />
      </div>
      {(risks || riskDraft) && (
        <div hidden={!risks} className="register">
          <Risks
            projectWide={projectRisks}
            project={project}
            {...shared}
            writing={writingRisk}
            save={(id, risks) => updateAnalysis(id, { risks })}
          />
        </div>
      )}
      {(testability || assessmentDraft) && (
        <div hidden={!testability} className="register">
          <Testability
            {...shared}
            writing={writingAssessment}
            save={(id, testability) => updateAnalysis(id, { testability })}
          />
        </div>
      )}
      {(clarifications || questionDraft) && (
        <div hidden={!clarifications} className="register">
          <Clarifications
            projectWide={projectQuestions}
            project={project}
            {...shared}
            writing={writingQuestion}
            save={(id, clarifications) =>
              updateAnalysis(id, { clarifications })
            }
          />
        </div>
      )}
      {section && (
        <PlanPage
          key={section}
          section={section}
          data={data}
          busy={busy}
          temporary={!hosted && !store.file}
          error={error}
          draft={drafts[section]}
          change={(draft) => {
            fail("");
            setDrafts((prev) => ({ ...prev, [section]: draft }));
          }}
          save={async (rows) => {
            if (
              await run(async () => {
                await store.savePlanning(section, rows);
                setData(await refreshSaved());
              })
            ) {
              setDrafts((prev) => ({ ...prev, [section]: undefined }));
            }
          }}
        />
      )}
      {planning && (
        <ScopeEditor
          data={data}
          draft={scopeDraft}
          change={setScopeDraft}
          temporary={!hosted && !store.file}
          busy={busy}
          error={error}
          save={async (scope) => {
            const ok = await run(async () => {
              await store.saveScope(scope);
              setData(await refreshSaved());
            });
            if (ok) setScopeDraft(undefined);
            return ok;
          }}
        />
      )}
      {(trace || caseDraft) && (
        <div hidden={!trace} className="register">
          <Traceability
            data={data}
            temporary={!hosted && !store.file}
            project={project}
            busy={busy}
            error={error}
            writing={writingCase}
            showDetails={showDetails}
            inspect={(r) => {
              reset();
              archiveView(false);
              open(r);
              showDetails();
            }}
            canInspect={!blocked}
            add={(test) =>
              run(async () => {
                await store.addCase(test);
                setData(await refreshSaved());
                focus(test.req);
              })
            }
          />
        </div>
      )}
      <div
        hidden={
          overview ||
          stagePage ||
          !!section ||
          planning ||
          criteria ||
          risks ||
          testability ||
          clarifications ||
          trace
        }
        className="register"
      >
        {pendingDraft && (
          <div className="reqNotice">
            Finish editing in{" "}
            {[
              ...stageDrafts,
              ...editingPlans.map((key) => sections[key].title),
              scopeDraft && "Scope & Objectives",
              criterionDraft && "Acceptance Criteria",
              riskDraft && "Risks",
              assessmentDraft && "Testability",
              questionDraft && "Clarifications",
              caseDraft && "Traceability",
            ]
              .filter(Boolean)
              .join(", ")}{" "}
            before archiving or signing out.
          </div>
        )}
        <div className="reqHeader">
          <h1>
            Requirements{" "}
            <small>
              {rows.length}
              {archived ? " archived" : ""}
            </small>
          </h1>
          <div className="reqButtons">
            <button
              aria-pressed={charts}
              title="Show charts"
              onClick={() => showCharts(!charts)}
            >
              <ChartNoAxesCombined />
              Charts
            </button>
            {store.file && (
              <>
                {mutable && (
                  <button
                    disabled={blocked}
                    onClick={() => void run(pickImport)}
                  >
                    <Upload />
                    Import
                  </button>
                )}
                <Picker
                  icon={<Download />}
                  label="Export requirements"
                  value=""
                  placeholder="Export"
                  disabled={busy || !rows.length}
                  options={["CSV", "Excel (.xlsx)"]}
                  onChange={(v) => exportFile(v === "CSV" ? "csv" : "xlsx")}
                />
              </>
            )}
            {mutable && (
              <button
                className="primary"
                disabled={blocked}
                onClick={() => open()}
              >
                <Plus />
                New requirement
              </button>
            )}
          </div>
        </div>
        <div className="contextLine">
          {hosted || store.file ? (
            <span>
              {project} · {session?.username ?? "Saved locally"}
            </span>
          ) : (
            <span>
              Temporary workspace · Changes are lost on reload. Open a folder in
              Probem desktop to save locally.
            </span>
          )}
        </div>
        {error && !editing && (
          <div role="alert">
            {error}
            <button aria-label="Dismiss" onClick={() => fail("")}>
              <X />
            </button>
          </div>
        )}
        {message && (
          <div className="reqNotice" role="status">
            {message}
            <button aria-label="Dismiss" onClick={() => notify("")}>
              <X />
            </button>
          </div>
        )}
        {pendingImport && (
          <div className="importReview">
            <b>Import {pendingImport.length} requirements?</b>
            <p>This adds new records. Existing titles are not merged.</p>
            <ul>
              {pendingImport.slice(0, 5).map((r, i) => (
                <li key={i}>{r.title}</li>
              ))}
            </ul>
            <button
              className="primary"
              disabled={busy || dirty}
              onClick={() => void run(confirmImport)}
            >
              Confirm import
            </button>
            <button disabled={busy} onClick={() => preview(undefined)}>
              Cancel
            </button>
          </div>
        )}
        {charts && <Insights items={rows} />}
        {all.length > 0 && (
          <div className="reqToolbar">
            <label className="reqSearch">
              <Search />
              <input
                aria-label="Search requirements"
                placeholder="Search ID, title, module, tag…"
                type="search"
                value={query}
                onChange={(e) => {
                  search(e.target.value);
                  select([]);
                }}
              />
            </label>
            <Picker
              label="Type filter"
              value={kind}
              options={kinds}
              placeholder="All types"
              clear
              onChange={(v) => {
                filterKind(v);
                select([]);
              }}
            />
            <Picker
              label="Priority filter"
              value={priority}
              options={priorities}
              placeholder="All priorities"
              clear
              onChange={(v) => {
                filterPriority(v);
                select([]);
              }}
            />
            <Picker
              label="Status filter"
              value={status}
              options={statuses}
              placeholder="All statuses"
              clear
              onChange={(v) => {
                filterStatus(v);
                select([]);
              }}
            />
            <Picker
              label="Show records"
              value={archived ? "Archived" : "Active"}
              options={["Active", "Archived"]}
              onChange={(v) => {
                archiveView(v === "Archived");
                select([]);
              }}
            />
            {(query || status || kind || priority) && (
              <button onClick={reset}>Clear filters</button>
            )}
          </div>
        )}
        {selected.length > 0 && (
          <div className="bulk">
            <b>{selected.length} selected</b>
            {mutable && !archived && (
              <>
                <Picker
                  disabled={blocked}
                  label="Change status"
                  placeholder="Set status"
                  value=""
                  options={statuses}
                  onChange={(v) => bulk({ status: v as Requirement["status"] })}
                />
                <Picker
                  disabled={blocked}
                  label="Change priority"
                  placeholder="Set priority"
                  value=""
                  options={priorities}
                  onChange={(v) =>
                    bulk({ priority: v as Requirement["priority"] })
                  }
                />
              </>
            )}
            {mutable && (
              <button
                disabled={blocked || pendingDraft}
                onClick={() => bulk({ archived: !archived })}
              >
                {archived ? "Restore" : "Archive"}
              </button>
            )}
            <button onClick={() => select([])}>Clear selection</button>
          </div>
        )}
        {!rows.length ? (
          <div className="reqEmpty">
            <FilePlus2 />
            <h2>
              {!all.length
                ? "Add your first requirement"
                : archived
                  ? "No matching archived requirements"
                  : "No matching requirements"}
            </h2>
            {!all.length && (
              <p>
                {mutable
                  ? "Start with a title. Add a description, choose a module and set a priority when ready."
                  : "The tester has not added requirements yet."}
              </p>
            )}
            {!!store.file && !all.length && mutable && (
              <small>
                CSV and Excel imports need a title column. Up to 1,000 rows per
                file.
              </small>
            )}
          </div>
        ) : (
          <div className="tableScroll">
            <table aria-label="Requirements">
              <thead>
                <tr>
                  <th>
                    <input
                      aria-label="Select all results"
                      type="checkbox"
                      checked={checked}
                      ref={(el) => {
                        if (el)
                          el.indeterminate = !!selected.length && !checked;
                      }}
                      onChange={() =>
                        select(checked ? [] : rows.map((r) => r.id))
                      }
                    />
                  </th>
                  {columns.map(([key, label]) => (
                    <th
                      key={key}
                      aria-sort={
                        sort.key !== key
                          ? "none"
                          : sort.direction === 1
                            ? "ascending"
                            : "descending"
                      }
                    >
                      <button
                        onClick={() =>
                          order({
                            key,
                            direction: sort.key === key ? -sort.direction : 1,
                          })
                        }
                      >
                        {label}
                        {sort.key !== key ? (
                          <ArrowUpDown />
                        ) : sort.direction === 1 ? (
                          <ArrowUp />
                        ) : (
                          <ArrowDown />
                        )}
                      </button>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr
                    key={r.id}
                    aria-selected={selected.includes(r.id)}
                    className={record?.id === r.id ? "viewing" : ""}
                    onClick={() => open(r)}
                  >
                    <td onClick={(e) => e.stopPropagation()}>
                      <input
                        aria-label={"Select " + code(r.id)}
                        type="checkbox"
                        checked={selection.includes(r.id)}
                        onChange={(e) =>
                          select(
                            e.target.checked
                              ? [...selection, r.id]
                              : selection.filter((id) => id !== r.id),
                          )
                        }
                      />
                    </td>
                    <td>{code(r.id)}</td>
                    <td>
                      <button
                        className="recordTitle"
                        disabled={blocked}
                        title={r.title}
                      >
                        <span>{r.title}</span>
                        {!!r.attachments?.length && <Paperclip />}
                      </button>
                    </td>
                    <td>{r.kind}</td>
                    <td>{r.module || "—"}</td>
                    <td data-priority={r.priority}>{r.priority}</td>
                    <td>
                      <span className="reqStatus" data-status={r.status}>
                        {r.status}
                      </span>
                    </td>
                    <td>{r.feature || "—"}</td>
                    <td>{dateLabel(r.updatedAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {editing && (
          <Editor
            items={all}
            key={editing.id ?? "new"}
            record={record}
            draft={editing.draft}
            edit={(draft) => {
              setEditing({ ...editing, draft });
              fail("");
              confirmDiscard(false);
            }}
            save={() => void save()}
            close={close}
            dirty={dirty}
            locked={!mutable}
            busy={busy}
            error={error}
            report={fail}
            file={store.file}
            discard={discard}
            cancelDiscard={() => confirmDiscard(false)}
          />
        )}
      </div>
    </>
  );
}
