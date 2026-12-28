import type { RecordSet } from "../requirements/model";
import type { PlanRow, PlanSection } from "./sections";
import { characteristics, sections, validateRow } from "./sections";
import { score } from "../requirements/riskModel";
import { overdue } from "../requirements/analysisDates";
import { techniqueProgress } from "./techniqueDesign";

export const links = (value?: string) => value?.split(",").filter(Boolean) ?? [];
const number = (v?: string) => Number(v || 0);
const sum = (rows: PlanRow[], key: string) => rows.reduce((total, row) => total + number(row[key]), 0);
const hours = (n: number) => n.toLocaleString(undefined, { maximumFractionDigits: 2 }) + " h";
export function effort(row: PlanRow) {
  return number(row.hours) + number(row.retestHours) + number(row.regressionHours);
}
export function resourceSignals(rows: PlanRow[], row: PlanRow) {
  const notes: string[] = [];
  if (row.actualHours && number(row.actualHours) > effort(row)) notes.push("Actual effort exceeds planned effort");
  if (!row.week) return notes;
  const sameWeek = rows.filter((r) => r.owner.trim().toLowerCase() === row.owner.trim().toLowerCase() && r.week === row.week);
  const limits = sameWeek.map((r) => number(r.weeklyCapacity)).filter(Boolean);
  if (limits.length && sameWeek.reduce((n, r) => n + effort(r), 0) > Math.min(...limits))
    notes.push("Weekly capacity exceeded · " + hours(sameWeek.reduce((n, r) => n + effort(r), 0)) + " planned");
  if (new Set(limits).size > 1) notes.push("Conflicting weekly capacity entries");
  return notes;
}
export function estimateHours(rows: PlanRow[], caseCount: number) {
  const timed = rows.filter((r) => number(r.actualHours) > 0 && number(r.caseCount) > 0);
  const count = sum(timed, "caseCount");
  return count > 0 && caseCount > 0 ? Math.round(sum(timed,"actualHours") / count * caseCount * 100) / 100 : undefined;
}
const day = 86400000;
function monday(date: string) {
  const d = new Date(date + "T00:00:00Z");
  if (!Number.isFinite(d.getTime())) return "";
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  return d.toISOString().slice(0,10);
}
function overlapHours(row: PlanRow, week: string) {
  const start = Date.parse(row.start), end = Date.parse(row.due), begin = Date.parse(week);
  if (![start,end,begin].every(Number.isFinite) || end < start) return 0;
  const overlap = Math.max(0, Math.min(end + day, begin + day * 7) - Math.max(start,begin));
  return overlap / (end - start + day) * number(row.effortHours);
}
export function scheduleSignals(row: PlanRow, rows: PlanRow[], resources: PlanRow[]) {
  const notes: string[] = [];
  if (row.status !== "Done" && overdue(row.due)) notes.push("Overdue milestone");
  if (row.status !== "Done" && !overdue(row.due) && Date.parse(row.due) - Date.now() <= day * 3)
    notes.push("Due within 3 days");
  for (const id of links(row.dependencyIds)) {
    const dependency = rows.find((r) => r.id === id);
    if (dependency && (dependency.status === "Blocked" || dependency.status !== "Done" && overdue(dependency.due) || dependency.due > row.start))
      notes.push("Dependency at risk · " + dependency.title);
  }
  if (row.owner && row.effortHours && row.start && row.due) {
    const owner = row.owner.trim().toLowerCase();
    const ownerRows = rows.filter((r) => r.owner?.trim().toLowerCase() === owner);
    for (const allocation of resources.filter((r) => r.owner.trim().toLowerCase() === owner && r.week && number(r.weeklyCapacity))) {
      const week = monday(allocation.week);
      if (overlapHours(row,week)>0 && ownerRows.reduce((n,r)=>n+overlapHours(r,week),0)>number(allocation.weeklyCapacity)) {
        notes.push("Schedule exceeds weekly capacity · " + week); break;
      }
    }
  }
  return notes;
}
export function suggestedTypes(data: RecordSet) {
  const active = data.items.filter((r)=>!r.archived);
  const result = new Map<string,string>();
  if (active.some(r=>r.kind === "Functional" || r.kind === "Business Rule")) result.set("Functional","Functional requirements");
  if (active.some(r=>r.kind === "Non-Functional")) result.set("Non-functional","Non-functional requirements");
  const risks = active.flatMap(r=>r.risks??[]).filter(r=>score(r)>=10);
  for (const type of ["Security","Performance","Usability"] as const)
    if (risks.some(r=>r.category===type)) result.set(type,"High / critical "+type.toLowerCase()+" risk");
  if (active.some(r=>r.history?.length && r.history.length>1) || data.cases.some(c=>c.needsRetest)) result.set("Regression","Changed requirements or cases needing retest");
  if (data.defects.some(d=>d.status!=="closed")) result.set("Confirmation","Open defects");
  if (risks.some(r=>r.category==="Integration")) result.set("Functional","Integration risk");
  return [...result].filter(([title])=>!data.planning?.types?.some(r=>r.title===title));
}
export function qualityResult(row: PlanRow, data: RecordSet) {
  const reqs = new Set(links(row.requirementIds).map(Number));
  for (const type of (data.planning?.types??[]).filter(t=>links(row.testTypeIds).includes(t.id)))
    for (const id of links(type.requirementIds)) reqs.add(Number(id));
  const caseIds = new Set(links(row.caseIds).map(Number));
  for (const type of (data.planning?.types??[]).filter(t=>links(row.testTypeIds).includes(t.id)))
    for (const id of links(type.caseIds)) caseIds.add(Number(id));
  for (const c of data.cases.filter(c=>reqs.has(c.req))) caseIds.add(c.id);
  if (!row.metric || row.metric==="Manual") return { linked: caseIds.size };
  const cases = new Set(data.cases.filter(c=>caseIds.has(c.id)&&!c.needsRetest).map(c=>c.id));
  const latest = new Map(data.attempts.map(a=>[a.case,a]));
  const values = [...latest.values()].filter(a=>cases.has(a.case) && (!data.build || a.build===data.build)).flatMap(a=>{
    if (row.metric==="k6 p95 (ms)" && a.k6) return [a.k6.p95Ms];
    if (row.metric==="k6 failure rate (%)" && a.k6) return [a.k6.failureRate * 100];
    if (row.metric==="Lighthouse accessibility score (%)" && a.source==="lighthouse") {
      if (a.lighthouseAccessibility != null) return [a.lighthouseAccessibility];
      const m = a.evidence.match(/accessibility score (\d+(?:\.\d+)?)/i);
      return m ? [Number(m[1])*100] : [];
    }
    return [];
  });
  const atLeast = row.operator ? row.operator==="At least" : row.metric.startsWith("Lighthouse");
  const actual = values.length ? (atLeast ? Math.min(...values) : Math.max(...values)) : undefined;
  return { linked:caseIds.size, measured:values.length, actual, met:actual!==undefined && row.threshold!==undefined && row.threshold!=="" &&
    (atLeast ? actual>=number(row.threshold) : actual<=number(row.threshold)) };
}
export function rowSignals(section: PlanSection, row: PlanRow, data: RecordSet) {
  const rows = data.planning?.[section]??[];
  if (section==="resources") return resourceSignals(rows,row);
  if (section==="schedule") return scheduleSignals(row,rows,data.planning?.resources??[]);
  if (section==="deliverables") {
    const stale = row.status==="Accepted" && !!row.acceptedVersion && Number(row.acceptedVersion)<(data.version ?? data.workspace.state.version ?? 0);
    return [...(stale?["Workspace changed since acceptance"]:[]),...(row.status!=="Accepted"&&overdue(row.due)?["Overdue deliverable"]:[])];
  }
  if (section==="types") {
    const count = data.cases.filter(c=>links(row.caseIds).includes(String(c.id)) || links(row.requirementIds).includes(String(c.req))).length;
    return count ? [count+" linked test cases"] : ["No linked test cases"];
  }
  if (section==="techniques") {
    const p=techniqueProgress(row,data.cases,data.attempts,data.build);
    return p.target ? [p.linked+" / "+p.target+" cases · "+p.executed+" executed"] : [];
  }
  if (section==="quality" && row.decision==="Include") {
    const q=qualityResult(row,data);
    return [...(!row.measure?["Measure missing"]:[]),...(!q.linked?["No linked test cases"]:[]),
      ...(row.metric&&row.metric!=="Manual"?[q.actual==null?"No matching imported results":(q.met?"Meets":"Below target / exceeds limit")+" · "+q.actual.toFixed(2)+" ("+q.measured+" results)"]:[])];
  }
  if (section==="mitigation") {
    const [id,riskId]=(row.risk??"").split(":").map(Number);
    const risk=data.items.find(r=>r.id===id)?.risks?.find(r=>r.id===riskId);
    return risk ? [risk.caseIds?.length ? risk.caseIds.length+" linked test cases" : "No linked verification tests",...(row.status!=="Done"&&overdue(row.due)?["Overdue action"]:[])] : [];
  }
  return [];
}
export function planOverview(data: RecordSet) {
  const scope=data.scope;
  const rows=[{key:"scope",label:"Scope & Objectives",complete:!!(scope?.objectives.trim()&&scope.plan.trim()&&scope.build.trim())}];
  for(const key of Object.keys(sections) as PlanSection[]) {
    const items=data.planning?.[key]??[];
    rows.push({key,label:sections[key].title,complete:items.length>0 && (key!=="quality"||items.length===characteristics.length) &&
      items.every(row=>!validateRow(key,row,row))});
  }
  const baseline=data.workspace.state.planningBaseline;
  const json = (value: unknown) => JSON.stringify(value ?? null, (_key, entry: unknown) =>
    entry && typeof entry === "object" && !Array.isArray(entry)
      ? Object.fromEntries(Object.entries(entry).sort(([a], [b]) => a.localeCompare(b)))
      : entry,
  );
  const normalizeScope = (value: typeof scope) => value && ({
    ...value,
    exclusions: value.exclusions ?? [],
    objectiveMeasures: value.objectiveMeasures ?? [],
    assumptionReviews: value.assumptionReviews ?? [],
  });
  const changes=baseline?rows.filter(({key})=>key==="scope"
    ? json(normalizeScope({...baseline.scope,plan:baseline.plan,build:baseline.build}))!==json(normalizeScope(scope))
    : json(baseline.planning[key as PlanSection]??[])!==json(data.planning?.[key as PlanSection]??[])):[];
  return {rows, changes, baseline};
}
