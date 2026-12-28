import { validateExamples } from "./criterionTools";
import { overdue } from "./analysisDates";
import { score } from "./riskModel";
import { hosted } from "../../hosted";
import { canTest } from "../stage";
import {
  call,
  type Requirement,
  type Risk,
  type Criterion,
  type Case,
  type Scope,
  type Workspace,
  type Payload,
  type Session,
} from "../../workspace";
import { previewWorkflow } from "../previewWorkflow";
import { sections, validateRow, type Planning, type PlanRow, type PlanSection } from "../planning/sections";
import { hasExitCriterion, validateScopeDetails } from "../planning/scopeDetails";
import { fields, validate } from "./model";
import type { Store, RecordSet } from "./model";

export function desktopStore(project: string, session: Session): Store {
  let version: number | undefined;
  const request = <T>(op: string, data: Payload = {}) =>
    // Deletion must use the version shown in the confirmation dialog.
    call<T>(project, session.token, op, op === "requirement_delete" ? data : { ...data, version });
  async function write(data: Payload) {
    const saved = await request<{ id: number; version: number }>(
      "requirement",
      data,
    );
    version = saved.version;
    return saved.id;
  }
  return {
    role: session.role,
    command: (op, data) => request<string>(op, data),
    loadCoverageTrend: () => request("coverage_trend"),
    loadPrevious: () => request("trace_previous"),
    async savePlanning(section, rows) {
      await request("planning", { section, rows });
    },
    async saveScope({ plan, build, ...scope }) {
      await request("scope", { scope, plan, build });
    },
    async read() {
      const readAt = Date.now();
      const workspace = await request<Workspace>("read");
      const { state } = workspace;
      version = state.version;
      return {
        workspace,
        readAt,
        items: state.requirements,
        scope: {
          ...(state.scope ?? {
            objectives: "",
            included: "",
            excluded: "",
            assumptions: "",
            requirements: [],
          }),
          plan: state.plan,
          build: state.build,
        },
        planning: state.planning,
        quality: state.quality,
        cases: state.cases,
        attempts: state.attempts,
        defects: state.defects,
        revision: state.revision,
        build: state.build,
        version,
        locked:
          session.role !== "personal" &&
          (state.approved || !canTest(session.role)),
      };
    },
    async addCase(test) {
      await request("case", test);
    },
    save: (draft, id) => write({ ...draft, id }),
    async updateAnalysis(id, patch) {
      await write({ id, ...patch });
    },
    async bulk(ids, change) {
      await request("requirements_bulk", { ids, ...change });
    },
    async importRows(items) {
      await request("requirements_import", { items, updateExisting: true });
    },
    accounts: request,
    file: hosted ? undefined : request,
    images: () => request("runner_images"),
    runner: (op, profile, image) => request("runner_" + op, { profile, image }),
  };
}

const reviewFields = ["title", "description", "kind",
  "source", "sourceType", "dependencies", "attachments", "acceptance"] as const;
const criterionFields = ["text", "given", "when", "then", "format"] as const;
function criterionChanged(before: Criterion, after?: Criterion) {
  return !after || criterionFields.some((key) => before[key] !== after[key])
    || JSON.stringify(before.examples ?? []) !== JSON.stringify(after.examples ?? []);
}

function validateAssignment(owner = "", date = "") {
  if (new TextEncoder().encode(owner.trim()).length > 256 || /[\x00-\x1f\x7f-\x9f]/u.test(owner.trim()))
    throw new Error("Enter a name up to 256 bytes.");
  if (date && (!/^\d{4}-\d{2}-\d{2}$/.test(date)
    || !Number.isFinite(Date.parse(date)) || new Date(date).toISOString().slice(0, 10) !== date))
    throw new Error("Enter a valid due date.");
}

// Workspace without a local project is an explicitly temporary scratch list.
export function temporaryStore(): Store {
  const items: Requirement[] = [];
  let planning: Planning = {};
  let scope: Scope | undefined;
  let planningBaseline: Workspace["state"]["planningBaseline"];
  const planningHistory: NonNullable<Workspace["state"]["planningHistory"]> = [];
  const cases: Case[] = [];
  const preview = previewWorkflow(items, cases);
  const history: Workspace["history"] = [];
  function log(op: string, detail = "") {
    history.unshift({
      id: (history[0]?.id ?? 0) + 1,
      op,
      detail,
      role: "personal",
      at: new Date().toISOString(),
    });
    history.length = Math.min(history.length, 200);
  }
  function planEvent(section: string, detail: string) {
    planningHistory.push({ section, detail, at: new Date().toISOString(), revision: 1, actor: "Personal" });
    if (planningHistory.length > 200) planningHistory.shift();
  }
  function planRows(section: PlanSection, rows: PlanRow[]) {
    if (rows.length > 200) throw new Error("Expected up to 200 planning rows.");
    const previous = planning[section] ?? [];
    const managed = ["originalStart", "originalDue", "acceptedAt", "acceptedVersion"];
    const matched = new Set<PlanRow>();
    const ids = new Set<string>();
    const events: string[] = [];
    const next = rows.map((input) => {
      if (!input || Object.entries(input).some(([key, v]) => typeof v !== "string" ||
          key !== "id" && !managed.includes(key) && !sections[section].fields.some((field) => field.key === key))) {
        throw new Error("Invalid planning fields.");
      }
      const row = Object.fromEntries(Object.entries(input).map(([key, value]) => [key, value.trim()]));
      const old = previous.find((item) => !matched.has(item) &&
        (row.id && item.id === row.id || !item.id && item.title === row.title));
      if (old) matched.add(old);
      const issue = validateRow(section, row, old);
      const legacyWaiver = section === "criteria" && row.status === "Waived" && old &&
        ["status", "waiverReason", "waiverBy", "waiverUntil", "evidence"].every((key) => (old[key] ?? "") === (row[key] ?? ""));
      const legacyBlocker = section === "mitigation" && old && !row.blockedReason &&
        Object.keys({ ...old, ...row }).every((key) => (row[key] ?? "") === (old[key] ?? ""));
      if (issue && !(legacyWaiver && issue === "Record the waiver reason, approver and expiry.") &&
          !(legacyBlocker && issue === "Blocker reason is required.")) throw new Error(issue);
      row.id ||= old?.id || crypto.randomUUID();
      if (!/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(row.id) || ids.has(row.id))
        throw new Error("Expected unique planning row IDs.");
      ids.add(row.id);
      for (const key of managed) {
        delete row[key];
        if (old?.[key]) row[key] = old[key];
      }
      if (section === "schedule") {
        row.originalStart ||= old?.start ?? row.start;
        row.originalDue ||= old?.due ?? row.due;
        if (old && (old.start !== row.start || old.due !== row.due)) events.push(
          row.title + " · dates " + old.start + " – " + old.due + " → " + row.start + " – " + row.due + " · " + row.shiftReason,
        );
      }
      if (section === "deliverables" && row.status === "Accepted" &&
          (!old || old.status !== row.status || old.evidence !== row.evidence || old.documentVersion !== row.documentVersion)) {
        row.acceptedAt = new Date().toISOString();
        row.acceptedVersion = String((history[0]?.id ?? 0) + 1);
        events.push(row.title + " · accepted version " + (row.documentVersion || "unspecified") + " · " + row.evidence);
      }
      if (!old || JSON.stringify(old) !== JSON.stringify(row)) {
        events.push([row.title, old ? "Updated" : "Added", row.status].filter(Boolean).join(" · "));
        if (section === "deliverables" && row.status === "Rejected") events.push(row.title + " · Rejection · " + row.revisionNotes);
      }
      return row;
    });
    for (const row of previous) if (!matched.has(row)) events.push(row.title + " · Removed");
    const catalog = preview.read(scope, planning).state.catalog;
    const allowed = {
      requirementIds: items.map((r) => String(r.id)),
      caseIds: cases.map((c) => String(c.id)),
      testTypeIds: (planning.types ?? []).map((row) => row.id),
      environmentIds: (catalog?.configuration ?? []).map((row) => row.id),
      dependencyIds: next.map((row) => row.id),
    };
    const parts = (value?: string) => value ? value.split(",") : [];
    for (const row of next) {
      for (const [key, values] of Object.entries(allowed)) {
        const linked = parts(row[key]);
        if (new Set(linked).size !== linked.length || linked.some((id) => !values.includes(id) || key === "dependencyIds" && id === row.id))
          throw new Error("Choose valid distinct " + key + ".");
      }
      if (section === "techniques" && row.techniqueRequirement &&
          !previous.some(old => old.id === row.id && old.techniqueRequirement === row.techniqueRequirement) &&
          !items.some((r) => !r.archived && String(r.id) === row.techniqueRequirement))
        throw new Error("Choose an active requirement for the technique.");
      if (section === "mitigation" && row.risk && !previous.some((r) => r.id === row.id && r.risk === row.risk) &&
          !items.some((r) => !r.archived && r.risks?.some((risk) => r.id + ":" + risk.id === row.risk)))
        throw new Error("Select an active risk.");
    }
    if (section === "schedule") {
      const dependencies = new Map(next.map((r) => [r.id, parts(r.dependencyIds)]));
      for (const row of next) {
        const visited = new Set<string>();
        const pending = [...(dependencies.get(row.id) ?? [])];
        while (pending.length) {
          const id = pending.pop()!;
          if (id === row.id) throw new Error("Circular milestone dependency.");
          if (visited.has(id)) continue;
          visited.add(id);
          pending.push(...(dependencies.get(id) ?? []));
        }
      }
    }
    if (section === "criteria" && scope?.objectiveMeasures?.some((row) =>
      hasExitCriterion(row.exitCriterion, previous) && !hasExitCriterion(row.exitCriterion, next)))
      throw new Error("Unlink the objective from this exit criterion first.");
    if (section === "types" && planning.quality?.some((row) => parts(row.testTypeIds).some((id) => !ids.has(id))))
      throw new Error("Unlink this test type from Quality Characteristics first.");
    if (section === "quality" && new Set(next.map((row) => row.title)).size !== next.length)
      throw new Error("Duplicate quality characteristic.");
    return { next, events };
  }
  function templatePlan(data: Payload) {
    if (!data.planning || typeof data.planning !== "object" || Array.isArray(data.planning))
      throw new Error("Expected planning template.");
    const result = { ...planning };
    const events: [PlanSection, string[]][] = [];
    const skip = new Set(["id", "originalStart", "originalDue", "acceptedAt", "acceptedVersion",
      "risk", "dependencyIds", "caseIds", "requirementIds", "testTypeIds", "environmentIds",
      "techniqueRequirement", "techniqueDesign", "evidence", "shiftReason", "revisionNotes",
      "waiverReason", "waiverBy", "waiverUntil", "actualHours"]);
    for (const [name, values] of Object.entries(data.planning)) {
      if (!Object.hasOwn(sections, name) || !Array.isArray(values)) throw new Error("Invalid template section.");
      const section = name as PlanSection;
      if (planning[section]?.length) continue;
      const clean = values.map((row) => {
        if (!row || typeof row !== "object" || Array.isArray(row) ||
          Object.values(row).some((value) => typeof value !== "string")) throw new Error("Invalid template row.");
        const fields = Object.fromEntries(Object.entries(row).filter(([key]) => !skip.has(key))) as PlanRow;
        if (fields.status !== undefined) fields.status = section === "criteria" ? "Pending" : "Planned";
        return fields;
      });
      const prepared = planRows(section, clean);
      result[section] = prepared.next;
      events.push([section, prepared.events]);
    }
    if (!scope?.objectives.trim() && data.scope && typeof data.scope === "object") {
      const record = data.scope as Record<string, unknown>;
      const value = (key: string) => typeof record[key] === "string" ? Array.from(record[key]).slice(0, 1024).join("") : "";
      scope = {
        plan: scope?.plan ?? "", build: scope?.build ?? "", requirements: scope?.requirements ?? [],
        objectives: value("objectives"), included: value("included"), excluded: value("excluded"), assumptions: value("assumptions"),
        exclusions: scope?.exclusions, objectiveMeasures: scope?.objectiveMeasures, assumptionReviews: scope?.assumptionReviews,
      };
    }
    planning = result;
    for (const [section, details] of events) for (const detail of details) planEvent(section, detail);
    planEvent("scope", "Imported plan template into empty sections");
  }
  function update(id: number, patch: Partial<Requirement>, dryRun = false) {
    const before = items[id - 1];
    const next = { ...before, ...patch, id };
    const at = new Date().toISOString();
    const changes: Record<string, string> = {};
    for (const [key, value] of Object.entries(patch)) {
      if (
        JSON.stringify(before?.[key as keyof Requirement]) !==
        JSON.stringify(value)
      )
        changes[key] =
          Array.isArray(value) &&
          ["criteria", "risks", "clarifications"].includes(key)
            ? (key === "criteria"
                ? "Acceptance criteria"
                : key === "risks"
                  ? "Risks"
                  : "Clarifications") +
              " updated (" +
              value.length +
              " total)"
            : key === "testability"
              ? "Testability assessment updated"
              : String(value);
    }
    let contentChanged = false;
    const invalidated = new Set<number>();
    if (patch.criteria) {
      for (const row of patch.criteria) {
        const invalid = validateExamples(row);
        if (invalid) throw new Error(invalid);
        if (new Set(row.caseIds).size !== (row.caseIds?.length ?? 0))
          throw new Error("Duplicate case link.");
        if (row.caseIds?.some((caseId) => !cases.some((c) => c.id === caseId && c.req === id)))
          throw new Error("Choose test cases from this requirement.");
      }
      for (const old of before?.criteria ?? []) {
        const row = patch.criteria.find((entry) => entry.id === old.id);
        if (criterionChanged(old, row)) {
          contentChanged = true;
          for (const caseId of [...(old.caseIds ?? []), ...(row?.caseIds ?? [])])
            invalidated.add(caseId);
        }
      }
    }
    const requirementChanged = before && reviewFields.some((key) =>
      JSON.stringify(before[key] ?? (["dependencies", "attachments"].includes(key) ? [] : "")) !==
      JSON.stringify(next[key] ?? (["dependencies", "attachments"].includes(key) ? [] : "")));
    if (patch.criteria && next.clarifications) {
      next.clarifications = next.clarifications.map((row) =>
        row.criterionId && !patch.criteria!.some((criterion) => criterion.id === row.criterionId)
          ? { ...row, criterionId: undefined }
          : row);
    }
    if (before && next.testability && Object.keys(next.testability.checks).length &&
      (requirementChanged || contentChanged || (before.criteria?.length ?? 0) !== (next.criteria?.length ?? 0))) {
      next.testability = { ...next.testability, checks: {} };
      changes.testability = "Review reset after requirement or AC edit";
    }
    const contentKeys = Object.keys(changes).filter((key) =>
      !["status", "archived", "comments", "clarifications", "testability", "risks"].includes(key));
    const review = before?.status === "Approved" && contentKeys.length > 0;
    const invalidateAll = review && contentKeys.some((key) => key !== "criteria");
    if (review) {
      next.status = "In Review";
      changes.status = "In Review";
    }
    if (next.status === "Approved" && before?.status !== "Approved" &&
      (!next.description?.trim() || !next.source?.trim() ||
        (!next.criteria?.length && !next.acceptance?.trim())))
      throw new Error("Approval requires a description, source reference and acceptance criteria.");
    if (dryRun) return;
    const legacy = contentChanged && !before?.criteria?.some((row) => row.caseIds?.length)
      && !patch.criteria?.some((row) => row.caseIds?.length);
    if (invalidateAll || (review && legacy) || invalidated.size || requirementChanged) {
      cases.forEach((test, index) => {
        if (test.req !== id || !(invalidateAll || (review && legacy) || invalidated.has(test.id) || requirementChanged && test.review)) return;
        const { history, ...snapshot }=test;
        cases[index] = {
          ...test,needsRetest:true,version:(test.version??1)+1,
          review: test.review ? "In review" : undefined,
          history:[...(history??[]),{version:test.version??1,at:new Date().toISOString(),
            summary:"Linked requirement or acceptance criterion changed",snapshot}].slice(-50),
        };
      });
    }
    const history = before?.history ?? [];
    items[id - 1] = {
      ...next,
      createdAt: before?.createdAt ?? at,
      updatedAt: at,
      history: [
        ...history,
        { at, version: history.length + 1, actor: "Workspace", changes },
      ],
    };
  }
  function scored(risk: Risk, at: string): Risk {
    const build = scope?.build ?? "";
    const previous = risk.scoreHistory?.at(-1);
    const residual = risk.residualLikelihood && risk.residualImpact
      ? risk.residualLikelihood * risk.residualImpact : undefined;
    if (previous?.score === score(risk) && previous.residual === residual && previous.build === build) return risk;
    return { ...risk, scoreHistory: [...(risk.scoreHistory ?? []).slice(-99),
      { revision: 1, build, at, score: score(risk), residual }] };
  }
  return {
    role: "personal",
    async command(op, data) {
      if (op === "planning_approve") {
        if (!scope?.objectives.trim() || !scope.plan.trim() || !scope.build.trim())
          throw new Error("Complete objectives, plan summary and target build first.");
        const by = typeof data?.by === "string" ? data.by.trim() : "";
        validateAssignment(by);
        if (!by) throw new Error("Enter an approver name.");
        const { plan, build, ...details } = scope;
        planningBaseline = structuredClone({ scope: details, plan, build, at: new Date().toISOString(), by, revision: 1, planning });
        planEvent("baseline", "Plan approved by " + by);
        log(op);
        return "Plan baseline saved for this session";
      }
      if (op === "planning_comment") {
        const section = String(data?.section ?? "");
        const text = typeof data?.text === "string" ? data.text.trim() : "";
        if (section !== "scope" && !Object.hasOwn(sections, section)) throw new Error("Unknown planning section.");
        if (!text || new TextEncoder().encode(text).length > 4096) throw new Error("Enter a comment up to 4096 bytes.");
        planEvent(section, "Comment · " + text);
        log(op, section);
        return "Comment saved for this session";
      }
      if (op === "planning_template") {
        templatePlan(data ?? {});
        log(op);
        return "Template applied for this session";
      }
      if (op === "risk_accept" || op === "risk_from_defect") {
        const at = new Date().toISOString();
        const defect = op === "risk_from_defect"
          ? preview.read(scope, planning).state.defects.find((row) => row.id === data?.defectId)
          : undefined;
        const id = defect ? cases.find((test) => test.id === defect.case)?.req : data?.id;
        const item = items.find((row) => !row.archived && row.id === id);
        if (!item) throw new Error("Choose an active requirement.");
        const risks = item.risks ?? [];
        if (op === "risk_accept") {
          const risk = risks.find((row) => row.id === data?.riskId && row.status !== "Closed");
          const by = "Personal";
          const reason = String(data?.reason ?? "").trim();
          const until = String(data?.until ?? "");
          validateAssignment(by, until);
          if (!risk || !reason || new TextEncoder().encode(reason).length > 4096 || !until || overdue(until))
            throw new Error("Enter a reason and an expiry today or later.");
          update(item.id, { risks: risks.map((row) => row === risk ? {
            ...scored(row, at), status: "Accepted", acceptance: { by: by + " (personal)", at, reason, until },
          } : row) });
        } else {
          if (!defect || (defect.severity !== "High" && defect.severity !== "Critical")
            || risks.length >= 100 || risks.some((row) => row.defectId === defect.id))
            throw new Error("Choose a High or Critical defect without a linked risk.");
          const risk: Risk = {
            id: Math.max(0, ...risks.map((row) => row.id)) + 1, defectId: defect.id, title: defect.title,
            description: "From DEF-" + String(defect.id).padStart(3, "0") + ". Review likelihood and impact before triage.",
            category: "Functional", likelihood: 3, impact: defect.severity === "Critical" ? 5 : 4,
            mitigation: "", status: "Open", caseIds: [defect.case], owner: defect.owner,
          };
          update(item.id, { risks: [...risks, scored(risk, at)] });
        }
        log(op);
        return "Saved for this session";
      }
      const message = await preview.command(op, { ...data, workspaceBuild: scope?.build }, scope, planning);
      log(op, String(data?.section ?? data?.category ?? ""));
      return message;
    },
    async savePlanning(section, rows) {
      const { next, events } = planRows(section, rows);
      planning = { ...planning, [section]: next };
      for (const event of events) planEvent(section, event);
      log("planning", section);
    },
    async saveScope(value) {
      const next = { ...scope, ...value,
        exclusions: value.exclusions ?? scope?.exclusions,
        objectiveMeasures: value.objectiveMeasures ?? scope?.objectiveMeasures,
        assumptionReviews: value.assumptionReviews ?? scope?.assumptionReviews,
      };
      const issue = validateScopeDetails(next, scope, planning.criteria);
      if (issue) throw new Error(issue);
      if (!next.objectives.trim() || [next.plan, next.build, next.objectives, next.included, next.excluded, next.assumptions]
        .some((text) => new TextEncoder().encode(text).length > 4096))
        throw new Error("Enter objectives and keep scope fields within 4096 bytes.");
      if (new Set(next.requirements).size !== next.requirements.length ||
          next.requirements.some((id) => !items.some((r) => r.id === id && !r.archived)))
        throw new Error("Select unique active requirements.");
      if (scope?.build && scope.build !== next.build)
        await preview.command("invalidate", { reason: "Target build changed" }, scope, planning);
      scope = structuredClone(next);
      planEvent("scope", "Scope, plan or target build updated");
      log("scope");
    },
    async read(): Promise<RecordSet> {
      const workspace = preview.read(scope, planning);
      const version = history[0]?.id ?? 0;
      workspace.state.version = version;
      workspace.state.planningBaseline = structuredClone(planningBaseline);
      workspace.state.planningHistory = structuredClone(planningHistory);
      workspace.state.quality = Object.fromEntries((planning.quality ?? []).map((row) => [
        row.title, row.decision === "Exclude" ? row.notes : "",
      ]));
      workspace.history = history.slice();
      return {
        workspace,
        items: [...items],
        planning,
        quality: workspace.state.quality,
        scope,
        cases: [...cases],
        revision: 1,
        version,
        build: scope?.build,
        attempts: workspace.state.attempts,
        defects: workspace.state.defects,
        locked: false,
      };
    },
    async addCase(test) {
      await preview.command("case", test, scope, planning);
      log("case");
    },
    async updateAnalysis(id, patch) {
      if (
        "risks" in patch &&
        planning.mitigation?.some(
          (row) =>
            row.risk?.startsWith(id + ":") &&
            !patch.risks.some((r) => row.risk === id + ":" + r.id),
        )
      )
        throw new Error(
          "Unlink the risk in Risk Mitigation before deleting it.",
        );
      const requirement = items.find((row) => row.id === id && !row.archived);
      if (!requirement) throw new Error("Choose an active requirement.");
      const at = new Date().toISOString();
      const questions = requirement.clarifications ?? [];
      if ("risks" in patch) {
        for (const risk of patch.risks) {
          validateAssignment(risk.owner, risk.dueDate);
          const values = [risk.residualLikelihood, risk.residualImpact];
          if (values.some((value) => value !== undefined) && !values.every((value) =>
            value !== undefined && Number.isInteger(value) && value >= 1 && value <= 5))
            throw new Error("Set both residual scores from 1 to 5.");
          const links = risk.caseIds ?? [];
          if (new Set(links).size !== links.length || links.some((caseId) =>
            !cases.some((test) => test.id === caseId && test.req === id)))
            throw new Error("Link distinct tests from this requirement.");
        }
        const risks = patch.risks.map((risk) => {
          const old = requirement.risks?.find((row) => row.id === risk.id);
          let status = risk.status;
          if (status === "Accepted") {
            if (old?.status !== "Accepted") throw new Error("Use Accept risk to record a decision and expiry.");
            if ((["title", "description", "mitigation", "likelihood", "impact", "residualLikelihood", "residualImpact"] as const)
              .some((key) => risk[key] !== old[key])) status = "Open";
          }
          return scored({ ...risk, status, defectId: old?.defectId, scoreHistory: old?.scoreHistory,
            acceptance: status === "Accepted" ? old?.acceptance : undefined }, at);
        });
        update(id, { risks });
        log("requirement");
        return;
      }
      if ("testability" in patch) {
        validateAssignment(patch.testability.owner, patch.testability.dueDate);
        if (!patch.testability.notes.trim() && Object.values(patch.testability.checks)
          .some((check) => check === "Blocked" || check === "NA"))
          throw new Error("Explain Blocked and N/A checks in Review notes.");
      }
      if ("clarifyBlocker" in patch) {
        const assessment = requirement.testability;
        if (!assessment?.notes.trim() || !Object.values(assessment.checks).includes("Blocked"))
          throw new Error("Save a blocked assessment with notes first.");
        const question = "How can we unblock testing for REQ-" + String(id).padStart(3, "0") + "?";
        if (questions.some((row) => row.question === question
          && row.context === assessment.notes && row.status !== "Resolved"))
          throw new Error("A clarification is already open for these notes.");
        if (questions.length >= 100) throw new Error("Maximum 100 clarifications.");
        update(id, { clarifications: [...questions, {
          id: Math.max(0, ...questions.map((row) => row.id)) + 1, question,
          context: assessment.notes, answer: "", reference: "Testability review",
          blocking: true, status: "Open", assignee: assessment.owner, dueDate: assessment.dueDate,
          createdAt: at, updatedAt: at,
        }] });
      } else if ("clarificationReply" in patch) {
        const reply = patch.clarificationReply;
        const question = questions.find((row) => row.id === reply.questionId);
        const text = reply.text.trim();
        if (!question || !text || new TextEncoder().encode(text).length > 4096
          || (question.replies?.length ?? 0) >= 200)
          throw new Error("Invalid reply or reply limit reached.");
        update(id, { clarifications: questions.map((row) => row === question
          ? { ...row, updatedAt: at, replies: [...(row.replies ?? []), { text, at, actor: "Personal" }] }
          : row) });
      } else if ("promoteClarification" in patch) {
        const question = questions.find((row) => row.id === patch.promoteClarification);
        if (question?.status !== "Resolved" || !question.answer.trim())
          throw new Error("Resolve the question before creating an acceptance criterion.");
        if (question.criterionId) throw new Error("This clarification already has an acceptance criterion.");
        const criteria = requirement.criteria ?? [];
        if (criteria.length >= 100) throw new Error("Maximum 100 acceptance criteria.");
        const criterionId = Math.max(0, ...criteria.map((row) => row.id),
          ...questions.map((row) => row.criterionId ?? 0)) + 1;
        update(id, {
          criteria: [...criteria, { id: criterionId, format: "Text", text: question.answer, given: "", when: "", then: "" }],
          clarifications: questions.map((row) => row === question ? { ...row, criterionId, updatedAt: at } : row),
        });
      } else if ("comment" in patch) {
        const row = items.find((item) => item.id === id);
        const text = patch.comment.trim();
        if (!row || row.archived || !text || new TextEncoder().encode(text).length > 4096 || (row.comments?.length ?? 0) >= 200)
          throw new Error("Invalid comment or comment limit reached.");
        row.comments = [...(row.comments ?? []), { actor: "Personal", at: new Date().toISOString(), text }];
      } else if ("clarifications" in patch) {
        const at = new Date().toISOString();
        const previous = items[id - 1].clarifications ?? [];
        const clarifications = patch.clarifications.map((q) => {
          validateAssignment(q.assignee, q.dueDate);
          validateAssignment(q.decidedBy);
          const links = q.requirementIds ?? [];
          if (links.length > 100 || new Set(links).size !== links.length ||
            links.some((ref) => ref === id || !items.some((item) => item.id === ref)))
            throw new Error("Choose distinct related requirements from this project.");
          if (!q.question.trim() || (q.status !== "Open" && !q.answer.trim()))
            throw new Error("Provide question and required answer.");
          const old = previous.find((r) => r.id === q.id);
          const unchangedDecision = old?.status === "Resolved" && old.answer === q.answer && old.decidedBy === q.decidedBy;
          return old === q
            ? q
            : { ...q, createdAt: old?.createdAt ?? at, updatedAt: at,
              replies: old?.replies, criterionId: old?.criterionId,
              resolvedAt: q.status === "Resolved" ? unchangedDecision ? old?.resolvedAt : at : undefined };
        });
        update(id, { clarifications });
      } else update(id, patch);
      log("requirement");
    },
    async save(draft, id = items.length + 1) {
      update(id, draft);
      log("requirement");
      return id;
    },
    async bulk(ids, change) {
      if (change.archived && cases.some((c) => ids.includes(c.req)))
        throw new Error("Cannot archive requirements linked to test cases");
      const { addTag, removeTag, ...base } = change;
      const tag = (addTag ?? removeTag)?.trim();
      if (tag !== undefined && (!tag || /[\u0000-\u001f\u007f-\u009f]/.test(tag) ||
        new TextEncoder().encode(tag).length > 128 || (addTag && removeTag)))
        throw new Error("Invalid tag (max 128 bytes)");
      const patches = ids.map((id) => {
        const row = items[id - 1];
        if (!row || (row.archived && base.archived !== false))
          throw new Error("Select active requirements");
        const patch: Partial<Requirement> = { ...base };
        if (tag) {
          const tags = row.tags ?? [];
          const matches = (v: string) => v.toLowerCase() === tag.toLowerCase();
          patch.tags = removeTag ? tags.filter((v) => !matches(v))
            : tags.some(matches) ? tags : [...tags, tag];
          if (patch.tags.length > 50) throw new Error("Expected up to 50 tags");
        }
        const problem = validate(fields({ ...row, ...patch }));
        if (problem) throw new Error(problem);
        update(id, patch, true);
        return { id, patch };
      });
      for (const { id, patch } of patches) update(id, patch);
      log("requirements_bulk");
    },
  };
}
