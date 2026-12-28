import { useAssignmentInbox } from "../assignmentInbox";
import { hosted, useLiveVersion } from "../../hosted";
import { adapters } from "../execution/adapters";
import { browserDownload, StageDownloads } from "../StageDownloads";
import { downloadTrace } from "./traceExport";
import { canApprove, canTest } from "../stage";
import { Overview } from "../Overview";
import { StageHost, isStagePage } from "../StageHost";
import { AccountMenu } from "../AccountMenu";
import type { EventRow, Payload, Session } from "../../workspace";
import { showToast } from "../../toasts";
import { PlanPage, type Draft } from "../planning/PlanPage";
import { PlanningOverview } from "../planning/PlanningOverview";
import { sectionFor, sections, type PlanSection } from "../planning/sections";
import { ScopeEditor } from "../planning/ScopeEditor";
import { Traceability } from "./Traceability";
import { Clarifications } from "./Clarifications";
import { Testability } from "./Testability";
import { Risks } from "./Risks";
import { Acceptance } from "./Acceptance";
import { Picker } from "./Picker";
import { Fragment, useCallback, useId, useState, useMemo, useRef, useEffect } from "react";
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  ChartNoAxesCombined,
  Download,
  FilePlus2,
  Paperclip,
  Plus,
  Upload,
  X,
} from "lucide-react";
import {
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
import { reviewImport, type ImportRow } from "./importReview";
import { Insights } from "./Insights";
import { coverageIndex, emptyFilters, filterRows } from "./filters";
import { BulkProperties, RequirementFilters } from "./RequirementFilters";
import { Editor } from "./Editor";
import { RequirementAttachments } from "./RequirementAttachments";

function deletionBlockers(data: RecordSet, ids: number[]) {
  const targets = new Set(ids);
  const blockers: string[] = [];
  const state = data.workspace.state;
  if (state.scope?.requirements.some((id) => targets.has(id)))
    blockers.push("Scope & Objectives");
  for (const row of data.items) {
    if (!targets.has(row.id) && row.dependencies?.some((id) => targets.has(id)))
      blockers.push(code(row.id) + " · " + row.title);
    if (!targets.has(row.id) && row.clarifications?.some((q) => q.requirementIds?.some((id) => targets.has(id))))
      blockers.push("Shared questions · " + code(row.id));
  }
  for (const [section, rows] of Object.entries(data.planning ?? {}))
    for (const row of rows)
      if (targets.has(Number(row.techniqueRequirement)) ||
        row.requirementIds?.split(",").some(id => targets.has(Number(id))))
        blockers.push("Planning · " + (sections[section as PlanSection]?.title ?? section) + " · " + row.title);
  for (const test of data.cases)
    if (targets.has(test.req)) blockers.push("Test case · " + test.title);
  for (const row of state.planning?.mitigation ?? [])
    if (targets.has(Number(row.risk?.split(":")[0])))
      blockers.push("Risk Mitigation · " + row.title);
  for (const [section, rows] of Object.entries(state.catalog ?? {}))
    for (const row of rows)
      if (targets.has(Number(row.req))) blockers.push(section + " · " + row.title);
  return blockers;
}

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
  changeSession: (session?: Session, signedOut?: boolean) => void;
  otherDrafts: () => boolean;
  accountSlot: HTMLDivElement | null;
  projectId?: string;
  guard: (dirty: boolean) => void;
  activityId: string;
  onActivity: (projectId: string, projectName: string, events: EventRow[]) => void;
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
  otherDrafts,
  guard,
  activityId,
  onActivity,
}: Props) {
  const [data, setData] = useState<RecordSet>();
  const notify = showToast;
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
  const [filters, setFilters] = useState(emptyFilters);
  const { archived } = filters;
  const filterStorage = projectId
    ? JSON.stringify(["probem.requirements.filters", projectId, session?.username ?? store.role])
    : undefined;
  const [sort, order] = useState<{ key: SortKey; direction: number }>({
    key: "id",
    direction: -1,
  });
  const deleteTitle = useId();
  const [review, setReview] = useState<{ ids: number[]; version?: number }>();
  const [selection, select] = useState<number[]>([]);
  const [editing, setEditing] = useState<Edit>();
  const [error, fail] = useState("");
  const [lastExport, setLastExport] = useState("");
  const [busy, wait] = useState(false);
  const [charts, showCharts] = useState(true);
  const [pendingImport, preview] = useState<ReturnType<typeof reviewImport>>();
  const [unused, setUnused] = useState<Record<string, number>>();
  const [discard, confirmDiscard] = useState(false);
  const saving = useRef(false);
  useEffect(() => {
    if (data) onActivity(activityId, project, data.workspace.history);
  }, [activityId, data?.workspace.history, onActivity, project]);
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
  const [comment, setComment] = useState("");
  const dirty =
    !!editing &&
    JSON.stringify(editing.draft) !== JSON.stringify(fields(record));
  useEffect(() => {
    guard(dirty || !!comment || busy || pendingDraft);
    return () => guard(false);
  }, [dirty, comment, busy, guard, pendingDraft]);
  const coverage = useMemo(() => coverageIndex(data), [data]);
  const rows = useMemo(() =>
    filterRows(all, filters, coverage)
      .sort((a, b) => compare(a, b, sort.key) * sort.direction),
    [all, filters, coverage, sort],
  );
  const selected = rows
    .filter((r) => selection.includes(r.id))
    .map((r) => r.id);
  const checked = selected.length === rows.length && !!rows.length;
  const mutable = data && !data.locked;
  const blocked = busy || dirty || !!comment;
  function reset() {
    setFilters(emptyFilters);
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
    if ((dirty || comment) && !discard) {
      confirmDiscard(true);
      return;
    }
    setEditing(undefined);
    setComment("");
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
      if (!editing.id) setEditing({ id, draft: editing.draft });
      const next = await refreshSaved();
      const saved = next.items.find((r) => r.id === id);
      if (!saved)
        throw new Error("Saved record unavailable. Refresh the project.");
      setData(next);
      setEditing((previous) =>
        previous?.draft === editing.draft
          ? { id, draft: fields(saved) }
          : previous?.id === id && previous.draft.status === editing.draft.status
            ? { ...previous, draft: { ...previous.draft, status: saved.status } }
            : previous,
      );
      if (!editing.id) {
        focus(id);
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
    const rows = await store.file?.<ImportRow[]>(
      "import_requirements_file",
    );
    if (rows?.length) preview(reviewImport(rows, all, data?.version));
  }
  async function scanUnused() {
    const files = await store.file?.<Record<string, number>>("unused_attachments");
    if (files && Object.keys(files).length) setUnused(files);
    else notify("No unused attachments found.");
  }
  async function cleanup() {
    if (!unused || editing || pendingDraft) return;
    const deleted = await store.file?.<number>("delete_unused_attachments", { files: unused });
    setUnused(undefined);
    notify("Deleted " + deleted + " of " + Object.keys(unused).length + " unused files.");
  }
  async function confirmImport() {
    if (!pendingImport || !store.importRows) return;
    if (pendingImport.version !== data?.version || !pendingImport.items.length) return;
    await store.importRows(pendingImport.items);
    preview(undefined);
    setData(await store.read());
    reset();
    setEditing(undefined);
    notify(pendingImport.items.length + " imported");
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
    if (["restore", "revise"].includes(op) && (dirty || comment || pendingDraft)) {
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
  const remoteVersion = useLiveVersion(session?.token, store.accounts ?? store.file);
  useAssignmentInbox(
    accountSlot && session?.token && !session.guest ? store.accounts : undefined,
    Math.max(remoteVersion ?? 0, data?.version ?? 0),
  );
  const behind =
    remoteVersion !== undefined && data && remoteVersion > (data.version ?? 0);
  useEffect(() => {
    if (busy || editing || pendingDraft || pendingImport || review) return;
    if (behind && !error) {
      void command("read");
    } else if (hosted && error && (!data || behind)) {
      const timer = window.setTimeout(() => void command("read"), 3000);
      return () => window.clearTimeout(timer);
    }
  }, [behind, busy, editing, pendingDraft, pendingImport, error, remoteVersion, data, review]);
  if (!data) return <div role="status">{error || "Loading requirements…"}</div>;
  const canDelete = ["lead", "owner"].includes(store.role) && mutable && !data.workspace.state.approved;
  const deleteBlocked = blocked || pendingDraft || !!pendingImport;
  const blockers = review ? deletionBlockers(data, review.ids) : [];
  const stale = behind || review?.version !== data.version;
  async function removeSelected() {
    if (!review || !canDelete || deleteBlocked || stale || blockers.length) return;
    await run(async () => {
      await store.command("requirement_delete", { ids: review.ids, version: review.version });
      setReview(undefined);
      select([]);
      setEditing(undefined);
      confirmDiscard(false);
      focus(undefined);
      setData(await refreshSaved());
      notify(review.ids.length + " deleted");
    });
  }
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
          Connecting to live updates…
        </p>
      )}
      {behind && error && !editing && !pendingDraft && !pendingImport && (
        <button disabled={busy} onClick={() => void command("read")}>
          Reload latest version
        </button>
      )}
      {behind && (editing || pendingDraft || pendingImport) && (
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
          otherDrafts={otherDrafts}
          disabled={blocked || pendingDraft}
        />
      )}
      {[...mountedPages].map((page) => (
        <StageHost
          accounts={store.accounts}
          file={hosted && (page === "MCP" || page === "My Access") ? store.accounts : store.file}
          projectKey={projectId ?? project}
          canSwitchRole={(session?.roles?.length ?? 0) > 1 && store.role !== "personal"}
          loadCoverageTrend={store.loadCoverageTrend}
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
            dirty || !!comment || existingDraft || stageDrafts.some((v) => v !== page)
          }
          error={error}
          message=""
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
          dirty={blocked || pendingDraft}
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
          cases={data.cases}
          attempts={data.attempts}
          build={data.build}
          create={(payload) => command("case", payload)}
          file={store.file}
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
            cases={data.cases}
            accept={canApprove(store.role) ? (id, riskId, reason, until) =>
              command("risk_accept", { id, riskId, reason, until }) : undefined}
            endorse={["lead", "pm", "owner"].includes(store.role) ? (id, riskId, note) =>
              command("risk_endorse", { id, riskId, note }) : undefined}
            fromDefect={canTest(store.role) ? (defectId) =>
              command("risk_from_defect", { defectId }) : undefined}
            defects={data.defects.flatMap((defect) => {
              if (defect.severity !== "High" && defect.severity !== "Critical") return [];
              const test = data.cases.find((entry) => entry.id === defect.case);
              return test ? [{ id: defect.id, title: defect.title, severity: defect.severity, requirement: test.req }] : [];
            })}
            save={(id, risks) => updateAnalysis(id, { risks })}
          />
        </div>
      )}
      {(testability || assessmentDraft) && (
        <div hidden={!testability} className="register">
          <Testability
            {...shared}
            writing={writingAssessment}
            clarify={async (id) => {
              if (!await updateAnalysis(id, { clarifyBlocker: true })) return false;
              focus(id);
              go("Clarifications");
              return true;
            }}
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
            exportDecisions={async (filename, contents) => {
              if (store.file) await store.file("download_stage", { filename, contents });
              else browserDownload(filename, contents, "text/csv;charset=utf-8");
            }}
            reply={(id, questionId, text) => updateAnalysis(id, { clarificationReply: { questionId, text } })}
            promote={(id, questionId) => updateAnalysis(id, { promoteClarification: questionId })}
            save={(id, clarifications) =>
              updateAnalysis(id, { clarifications })
            }
          />
        </div>
      )}
      {(section || planning) && (
        <PlanningOverview data={data} section={section ?? "scope"}
          role={store.role} busy={busy} dirty={blocked || pendingDraft}
          command={command} navigate={go}
          download={store.file ? (filename, contents) => store.file!("download_stage", { filename, contents }) : undefined}
        />
      )}
      {section && (
        <PlanPage
          key={section}
          section={section}
          data={data}
          busy={busy}
          temporary={!hosted && !store.file}
          error={error}
          createCase={(payload) => command("case",payload)}
          reportDraft={setReport}
          reviewCriteria={section === "criteria" && canTest(store.role)}
          approveWaiver={canApprove(store.role)}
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
              open(r);
              showDetails();
            }}
            canInspect={!blocked}
            loadPrevious={store.loadPrevious}
            spreadsheet={!!store.file}
            exportMatrix={async (format, rows) => { await downloadTrace(format, data, rows, project, store.file); }}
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
                    disabled={blocked || !!pendingImport || !!unused || pendingDraft}
                    onClick={() => void run(pickImport)}
                  >
                    <Upload />
                    Import
                  </button>
                )}
                {(["lead", "owner"].includes(store.role) || store.role === "personal") && (
                  <button
                    disabled={busy || !!editing || pendingDraft || !!pendingImport || !!unused}
                    onClick={() => void run(scanUnused)}
                  >
                    <Paperclip /> Find unused files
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
        {unused && (
          <div className="importReview" role="region" aria-label="Unused files">
            <b>Permanently delete {Object.keys(unused).length} unused files?</b>
            <p>These local files have no active, archived, evidence or snapshot references. Close other editors before deleting. This cannot be undone.</p>
            <ul style={{ maxHeight: 210, overflowY: "auto" }}>
              {Object.entries(unused).map(([id, bytes]) => (
                <li key={id}>{id.slice(33)} · {bytes.toLocaleString()} bytes · {id.slice(0, 8)}</li>
              ))}
            </ul>
            <button disabled={busy || !!editing || pendingDraft} onClick={() => void run(cleanup)}>
              Delete permanently
            </button>
            <button disabled={busy} onClick={() => setUnused(undefined)}>Cancel</button>
          </div>
        )}
        {pendingImport && (
          <div className="importReview" role="region" aria-label="Import preview">
            <b>{pendingImport.created} new · {pendingImport.items.length - pendingImport.created} updates · {pendingImport.preview.length - pendingImport.items.length} skipped</b>
            <p>Check IDs against this project. Blank IDs create records. Blank cells keep existing values.</p>
            <ol style={{ maxHeight: 240, overflowY: "auto" }}>
              {pendingImport.preview.map(({ id, title, action, changed }, i) => (
                <li key={i}>
                  {action} · {id ? code(id) + " · " : ""}{title}
                  {changed && (
                    <details>
                      <summary>View changes ({changed.length})</summary>
                      <ul>{changed.map((text) => <li key={text}>{text}</li>)}</ul>
                    </details>
                  )}
                </li>
              ))}
            </ol>
            {pendingImport.version !== data.version && <p role="alert">Project changed. Cancel and import again.</p>}
            <button
              className="primary"
              disabled={blocked || pendingDraft || behind || !mutable || !pendingImport.items.length || pendingImport.version !== data.version}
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
          <RequirementFilters
            key={filterStorage}
            storageKey={filterStorage}
            items={all}
            filters={filters}
            apply={(value) => {
              setFilters(value);
              select([]);
            }}
          />
        )}
        {selected.length > 0 && (
          <div className="bulk">
            <b>{selected.length} selected</b>
            {mutable && !archived && (
              <>
                <BulkProperties items={all} disabled={blocked} bulk={bulk} />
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
            {["lead", "owner"].includes(store.role) && (
              <>
                <button
                  className="deleteRequirements"
                  disabled={!canDelete || deleteBlocked || !!behind}
                  onClick={() => {
                    fail("");
                    setReview({ ids: selected, version: data.version });
                  }}
                >
                  Delete permanently
                </button>
                {!canDelete ? (
                  <span>Approved requirements cannot be deleted.</span>
                ) : (dirty || pendingDraft || pendingImport) && (
                  <span>Finish or discard drafts and imports before deleting.</span>
                )}
              </>
            )}
            <button onClick={() => select([])}>Clear selection</button>
          </div>
        )}
        {review && (
          <dialog
            className="requirementDeletion"
            aria-labelledby={deleteTitle}
            ref={(dialog) => { if (dialog && !dialog.open) dialog.showModal(); }}
            onCancel={(event) => {
              if (busy) event.preventDefault();
              else setReview(undefined);
            }}
          >
            <h2 id={deleteTitle}>Permanently delete {review.ids.length} selected?</h2>
            <ul>
              {all.filter((row) => review.ids.includes(row.id)).map((row) => (
                <li key={row.id}>{code(row.id)} · {row.title}</li>
              ))}
            </ul>
            <p>
              This cannot be undone. Criteria, risks, clarifications and links within
              the selection will be removed. Other records, files on disk, snapshots
              and backups stay unchanged.
            </p>
            {blockers.length > 0 && (
              <>
                <strong>Remove these references first. Nothing will be deleted.</strong>
                <ul>{blockers.map((item, i) => <li key={i}>{item}</li>)}</ul>
              </>
            )}
            {stale && <p role="alert">The project changed. Cancel and review the latest version.</p>}
            {error && <p role="alert">{error}</p>}
            <div className="reqButtons">
              <button disabled={busy} onClick={() => setReview(undefined)}>Cancel</button>
              <button
                className="deleteRequirements"
                disabled={!canDelete || deleteBlocked || !!stale || blockers.length > 0}
                onClick={() => void removeSelected()}
              >
                Delete permanently
              </button>
            </div>
          </dialog>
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
          <div className="tableScroll" role="region" aria-label="Requirement results" tabIndex={0}>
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
                    <Fragment key={key}>
                      <th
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
                      {key === "title" && (
                        <th scope="col" className="requirementAttachmentsHeader">
                          Attachments
                        </th>
                      )}
                    </Fragment>
                  ))}
                  <th className="requirementCounts" scope="col" title="Acceptance criteria · Test cases · Defects in this revision">
                    AC · Tests · Defects
                  </th>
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
                      </button>
                    </td>
                    <td
                      className="requirementAttachments"
                      onClick={(event) => event.stopPropagation()}
                    >
                      <RequirementAttachments
                        attachments={r.attachments ?? []}
                        file={store.file}
                        label={code(r.id) + " · " + r.title}
                      />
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
                    <td className="requirementCounts">
                      <span aria-label="Acceptance criteria">{coverage.get(r.id)?.criteria}</span> · {" "}
                      <span aria-label="Test cases">{coverage.get(r.id)?.cases}</span> · {" "}
                      <span aria-label="Defects in this revision">{coverage.get(r.id)?.defects}</span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {editing && (
          <Editor
            comment={comment}
            setComment={(text) => { setComment(text); confirmDiscard(false); }}
            postComment={async () => {
              if (record && await updateAnalysis(record.id, { comment })) setComment("");
            }}
            duplicate={() => {
              if (!record || blocked || !mutable) return;
              setEditing({ draft: { ...fields(record), title: record.title + " (copy)", status: "Draft", attachments: [], dependencies: [] } });
              fail("");
              notify("");
            }}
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
