import { isPerformance, isCaseReady, matchesCaseVersion } from "./caseTypes";
import type {
  Case,
  Requirement,
  Workspace,
  Payload,
  Scope,
} from "../workspace";
import type { Planning } from "./planning/sections";
import { attemptMatchesBuild, planningExecutionSuspended } from "./planning/criteria";

// Browser and unbound workspace sessions never issue a release decision.
export function previewWorkflow(items: Requirement[], cases: Case[]) {
  type State = Workspace["state"];
  const attempts: State["attempts"] = [];
  const defects: State["defects"] = [];
  const catalog: NonNullable<State["catalog"]> = {};
  let ready = false;
  let invalidated: string | undefined;
  function read(scope: Scope | undefined, planning: Planning): Workspace {
    const latest = new Map(attempts.map((a) => [a.case, a]));
    const pending = new Set(cases.filter(c => c.needsRetest).map(c => c.id));
    const results = [...latest.values()].filter(a => !pending.has(a.case) && attemptMatchesBuild(a, scope?.build ?? ""));
    const metrics = {
      total: items.filter((r) => !r.archived).length,
      mapped: new Set(cases.map((c) => c.req)).size,
      planned: cases.length,
      retries: attempts.length - latest.size,
      conclusive: results.filter((a) => ["pass", "fail"].includes(a.status))
        .length,
      passes: results.filter((a) => a.status === "pass").length,
    };
    return {
      state: {
        catalog: { ...catalog },
        planning,
        scope,
        plan: scope?.plan ?? "",
        build: scope?.build ?? "",
        revision: 1,
        approved: false,
        ready,
        invalidated,
        decision: "No-go",
        signoff: "",
        quality: {},
        waivers: [],
        requirements: [...items],
        cases: [...cases],
        attempts: [...attempts],
        defects: structuredClone(defects),
        metrics,
      },
      history: [],
      snapshots: [],
      draft: "",
      quality: [],
    };
  }
  async function command(op: string, data: Payload = {}, scope?: Scope, planning: Planning = {}) {
    if (op === "catalog") {
      const section = String(data.section);
      const rows = data.rows as Record<string, string>[];
      if (
        section === "configuration" &&
        Object.values(catalog)
          .flat()
          .some(
            (r) => r.environment && !rows.some((e) => e.id === r.environment),
          )
      )
        throw new Error("Unlink dependent records first.");
      if (section === "configuration" && planning.types?.some(type =>
        type.environmentIds?.split(",").filter(Boolean).some(id => !rows.some(row => row.id === id)))) {
        throw new Error("Unlink the environment from Test Types first.");
      }
      catalog[section] = rows;
      return "Saved for this session";
    }
    if (["case","case_update","case_batch"].includes(op)) {
      const incoming = op === "case_batch" ? data.rows as Payload[] : [data];
      if (!Array.isArray(incoming) || !incoming.length || incoming.length > 200) throw new Error("Expected 1–200 test cases.");
      const candidate = structuredClone(cases);
      const requirements = structuredClone(items);
      const details = structuredClone(catalog.caseDetails ?? []);
      const scenarios = structuredClone(catalog.scenarios ?? []);
      const scenario = data.scenarioId ? scenarios.find(row=>row.id===data.scenarioId) : undefined;
      if (data.scenarioId && !scenario) throw new Error("Save the scenario first.");
      const added: number[] = [];
      const updates = new Set<number>();
      const definitions = ["title","expected","gate","testType","steps","preconditions","stepExpected","datasetIds","sharedStepIds"] as const;
      for (const row of incoming) {
        const old = candidate.find(c=>c.id===row.id);
        if (row.id && (!old || updates.has(old.id) || scenario)) throw new Error("Invalid test case update.");
        if (old) updates.add(old.id);
        const req = old?.req ?? Number(row.req);
        const owner = requirements.find(item=>item.id===req && !item.archived);
        const key = old?.key ?? String(row.key ?? "").trim();
        if (!owner || !key || candidate.some(c=>c.id!==old?.id && c.key===key) || scenario && scenario.req!==String(req))
          throw new Error("Check requirement and unique mapping key.");
        const stored = details.find(entry=>entry.id===String(old?.id));
        const {id: _id, steps: _steps, preconditions: _preconditions, criterionId, criterionIds, riskId, ...fields} = row;
        const next = {...old,...fields, id: old?.id ?? candidate.length+1, req, key,
          steps: String(row.steps ?? old?.steps ?? stored?.notes ?? ""),
          preconditions: String(row.preconditions ?? old?.preconditions ?? stored?.value ?? ""),
        } as Case;
        if (!next.title?.trim() || !next.expected?.trim() || !["mandatory","optional","latency"].includes(next.gate))
          throw new Error("Enter title, expected result and release role.");
        if (next.gate==="latency") { next.gate="mandatory"; next.testType="performance"; }
        if (!old && row.testType && !next.review) next.review="Draft";
        const selected = criterionIds ?? (criterionId===undefined ? undefined : [criterionId]);
        if (selected!==undefined && (!Array.isArray(selected) || new Set(selected).size!==selected.length ||
          selected.some(id=>!owner.criteria?.some(ac=>ac.id===id))))
          throw new Error("Choose acceptance criteria from the case requirement.");
        for (const [ids,section] of [[next.datasetIds,"datasets"],[next.sharedStepIds,"sharedSteps"]] as const) {
          if (ids && (!Array.isArray(ids) || new Set(ids).size!==ids.length || ids.some(id=>!catalog[section]?.some(r=>r.id===id))))
            throw new Error("Choose distinct existing "+section+" records.");
        }
        const previousLinks = owner.criteria?.filter(ac=>ac.caseIds?.includes(next.id)).map(ac=>ac.id) ?? [];
        const edited=old && (definitions.some(field=>JSON.stringify(old[field]??"")!==JSON.stringify(next[field]??""))
          || selected!==undefined && (previousLinks.length!==selected.length || previousLinks.some(id=>!selected.includes(id))));
        if (next.review==="Ready" && (!old || old.review==="Draft" || old.review==="In review" && edited))
          throw new Error("Save this case for review before marking it ready.");
        if (old && edited) {
          const {history, ...snapshot}=old;
          next.history=[...(history??[]),{version:old.version??1,at:new Date().toISOString(),summary:"Case definition changed",snapshot}].slice(-50);
          next.version=(old.version??1)+1; next.review="In review"; next.needsRetest=true;
        }
        if (selected!==undefined) owner.criteria=owner.criteria?.map(ac=>{
          const ids=(ac.caseIds??[]).filter(id=>id!==next.id);
          return {...ac,caseIds:selected.includes(ac.id)?[...ids,next.id]:ids};
        });
        const risk=owner.risks?.find(r=>r.id===riskId);
        if (riskId!==undefined && !risk) throw new Error("Unknown linked risk.");
        if (risk) risk.caseIds=[...(risk.caseIds??[]),next.id];
        if (stored) Object.assign(stored,{notes:next.steps??"",value:next.preconditions??"",title:next.title});
        else if ((next.steps || next.preconditions) && details.length < 200) {
          details.push({id:String(next.id),title:next.title,notes:next.steps??"",value:next.preconditions??""});
        }
        if (old) candidate[candidate.indexOf(old)]=next;
        else { candidate.push(next); added.push(next.id); }
      }
      if (scenario) scenario.cases=[...(scenario.cases??"").split(",").filter(Boolean),...added].join(",");
      cases.splice(0,cases.length,...candidate);
      items.splice(0,items.length,...requirements);
      catalog.caseDetails=details;
      if (scenario) catalog.scenarios=scenarios;
    } else if (op === "ready") {
      if (
        !["build", "access", "data", "target", "plugins"].every(
          (k) => data[k] === true,
        )
      )
        throw new Error("Complete all readiness checks.");
      ready = true;
      invalidated = undefined;
    } else if (op === "invalidate") {
      ready = false;
      invalidated = String(data.reason);
    } else if (!ready) throw new Error("Complete readiness first.");
    else if (op === "manual") {
      if (planningExecutionSuspended(read(scope, planning).state))
        throw new Error("Testing is suspended. Review Planning suspend and resume criteria.");
      const c = cases.find((test) => test.id === data.case);
      const evidence = String(data.evidence ?? "").trim();
      const status = String(data.status);
      if (
        !c ||
        isPerformance(c) || !isCaseReady(c) ||
        !["pass", "fail", "blocked", "skipped"].includes(status) ||
        !evidence ||
        new TextEncoder().encode(evidence).length > 4096
      )
        throw new Error("Check case, status and evidence.");
      const datasetId=typeof data.datasetId==="string"?data.datasetId:undefined;
      if (c.datasetIds?.length && (!datasetId || !c.datasetIds.includes(datasetId) ||
        !catalog.datasets?.some(d=>d.id===datasetId && ["Ready","Used"].includes(d.status))))
        throw new Error("Choose a linked Ready or Used dataset.");
      const id = attempts.length + 1;
      const previous = attempts.filter((a) => a.case === c.id && a.datasetId===datasetId && matchesCaseVersion(c,a)).at(-1);
      if (c.needsRetest && ["pass", "fail"].includes(status))
        cases[cases.indexOf(c)] = { ...c, needsRetest: false };
      attempts.push({
        build: typeof data.workspaceBuild === "string" ? data.workspaceBuild : undefined,
        id,
        caseVersion:c.version??1,
        datasetId,
        durationMs: typeof data.durationMs==="number"?data.durationMs:undefined,
        case: c.id,
        status,
        evidence,
        category: data.category as string | undefined,
        retryOf: previous?.id,
        at: new Date().toISOString(),
        source: "manual",
        samples: [],
      });
      for (const d of defects)
        if (d.case === c.id && d.status === "ready-for-retest") {
          d.status = status === "pass" ? "closed" : "reopened";
          d.retest = id;
        }
    } else if (op === "defect") {
      const a = attempts.find((a) => a.id === data.attempt);
      if (
        !a ||
        a.status !== "fail" ||
        attempts.some((t) => t.case === a.case && t.id > a.id) ||
        !String(data.title ?? "").trim()
      )
        throw new Error("Select the latest failed attempt and enter a title.");
      defects.push({
        id: defects.length + 1,
        case: a.case,
        attempt: a.id,
        title: String(data.title),
        reproduction: data.reproduction as string | undefined,
        status: "open",
        createdAt: new Date().toISOString(),
        owner: data.owner as string | undefined,
        severity: data.severity as string | undefined,
      });
    } else if (op === "transition") {
      const d = defects.find((d) => d.id === data.id);
      const next: Record<string, string> = {
        open: "triaged",
        reopened: "triaged",
        triaged: "fixing",
        fixing: "ready-for-retest",
      };
      if (!d || !next[d.status]) throw new Error("Retest required.");
      d.status = next[d.status];
    } else throw new Error("Open a local project in Probem desktop.");
    return "Saved for this session";
  }
  return { command, read };
}
