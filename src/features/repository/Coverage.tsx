import { NextStep } from "../NextStep";
import { useMemo, useState } from "react";
import { Download, Search } from "lucide-react";
import type { StageProps } from "../stage";
import { browserDownload } from "../StageDownloads";
import { Picker } from "../requirements/Picker";
import { code } from "../requirements/model";
import type { TraceSnapshot } from "../requirements/trace";
import { buildCoverage, coverageTotals, type CoverageSelection } from "./coverageModel";
import "./coverage.css";

function csv(records: (string|number)[][]) {
  return records.map(row=>row.map(value=>{
    const text=String(value);
    return '"' + (/^\s*[=+@\-]/.test(text)?"'":"") + text.replaceAll('"','""') + '"';
  }).join(",")).join("\r\n")+"\r\n";
}

export function Coverage({w:{state}, file, loadCoverageTrend, go}:StageProps) {
  const [query,search]=useState("");
  const [scoped,setScoped]=useState(false);
  const [gaps,setGaps]=useState(false);
  const [build,changeBuild]=useState<string>();
  const [source,changeSource]=useState<CoverageSelection["source"]>("all");
  const [role,changeRole]=useState<CoverageSelection["role"]>("all");
  const [trend,setTrend]=useState<TraceSnapshot[]>();
  const [working,setWorking]=useState(false);
  const [error,fail]=useState("");
  const selectedBuild=build??state.build;
  const builds=[...new Set([state.build,...state.attempts.map(a=>a.build??"")])];
  const scope=new Set(state.scope?.requirements);
  const data=useMemo(()=>({...state,items:state.requirements}),[state]);
  const rows=useMemo(()=>buildCoverage(data,{build:selectedBuild,source,role}),[data,selectedBuild,source,role]);
  const scopeRows=scoped?rows.filter(row=>scope.has(row.requirement.id)):rows;
  const term=query.trim().toLowerCase();
  const visible=scopeRows.filter(row=>(!gaps||row.status!=="Passed")&&[
    code(row.requirement.id),row.requirement.title,row.status,...row.cases.map(c=>c.test.title),
  ].some(v=>v.toLowerCase().includes(term)));
  const totals=coverageTotals(scopeRows);
  const metrics=[
    ["Requirements with all criteria passing",totals.approvedCoverage,totals.requirements],
    ["ACs mapped",totals.mappedCriteria,totals.criteria],
    ["ACs passing",totals.passedCriteria,totals.criteria],
    ["Risks with passing verification",totals.testedRisks,totals.risks],
  ] as const;
  async function run(action:()=>Promise<void>) {
    setWorking(true); fail("");
    try { await action(); } catch(e) { fail(String(e)); } finally { setWorking(false); }
  }
  return <section className="caseCoverage">
    <div className="reqHeader"><h1>Coverage</h1><div className="reqButtons filterChoices" role="group" aria-label="Filter coverage scope">
      <button aria-pressed={!scoped} onClick={()=>setScoped(false)}>All active</button>
      <button aria-pressed={scoped} onClick={()=>setScoped(true)}>In scope</button>
    </div></div>
    <div className="contextLine">Revision {state.revision} · {selectedBuild||"Build not recorded"}
      <NextStep onClick={()=>go("Scope & Objectives")}>Review scope</NextStep>
    </div>
    <div className="coverageRatios">{metrics.map(([name,count,total])=><div key={name}>
      <small>{name}</small><strong>{total?Math.round(count/total*100)+"%":"—"}</strong>{" "}{count}/{total}
      <progress max={total||1} value={count} aria-label={name} />
    </div>)}</div>
    <div className="reqToolbar">
      <label className="reqSearch"><Search /><input type="search" aria-label="Search coverage" value={query} placeholder="Search requirements and cases…" onChange={e=>search(e.target.value)} /></label>
      <Picker label="Coverage build" value={String(builds.indexOf(selectedBuild))} options={builds.map((_,i)=>String(i))}
        display={i=>builds[Number(i)]||"Unrecorded build"} onChange={i=>changeBuild(builds[Number(i)])} />
      <Picker label="Execution source" value={source} options={["all","manual","automatic"]} onChange={v=>changeSource(v as CoverageSelection["source"])} />
      <Picker label="Release role" value={role} options={["all","mandatory","optional"]} onChange={v=>changeRole(v as CoverageSelection["role"])} />
      <label><input type="checkbox" checked={gaps} onChange={e=>setGaps(e.target.checked)} /> Only gaps</label>
    </div>
    <div className="reqButtons">
      <small>{totals.attempted}/{totals.cases} cases attempted · {totals.manual} manual · {totals.automatic} automatic</small>
      <button onClick={()=>go("Test Cases")}>Test Cases</button>
      <button onClick={()=>go("Traceability")}>Traceability</button>
      {loadCoverageTrend && <button disabled={working} onClick={()=>{ if(trend)setTrend(undefined);else void run(async()=>setTrend(await loadCoverageTrend())); }}>
        {trend?"Hide revision trend":"Show revision trend"}
      </button>}
      <button disabled={!visible.length||working} onClick={()=>void run(async()=>{
        const contents=csv([["Requirement","Title","Build","Scope","Source","Release role","Measure","ID","Status"],
          ...visible.flatMap(row=>{const base=[code(row.requirement.id),row.requirement.title,selectedBuild,scoped?"In scope":"All active",source,role];
            return [[...base,"Requirement","",row.status],
              ...row.criteria.map(ac=>[...base,"AC",ac.item.id,ac.status]),
              ...row.risks.map(risk=>[...base,"Risk",risk.item.id,risk.status])];})]);
        if(file) await file("download_stage",{filename:"development-coverage.csv",contents});
        else browserDownload("development-coverage.csv",contents,"text/csv;charset=utf-8");
      })}><Download /> Export CSV</button>
    </div>
    {error&&<p role="alert">{error}</p>}
    {trend&&<div className="stageCard"><h2>Revision trend</h2>
      {!trend.length&&<p>No previous revision snapshots.</p>}
      {trend.map(snapshot=>{
        const prior=buildCoverage(snapshot,{build:snapshot.build,source,role});
        const stats=coverageTotals(scoped?prior.filter(row=>scope.has(row.requirement.id)):prior);
        return <p key={snapshot.revision}>Revision {snapshot.revision} · {snapshot.build||"Unrecorded build"} · {stats.passedCriteria}/{stats.criteria} ACs passing · {stats.testedRisks}/{stats.risks} risks verified</p>;
      })}
      <p>Current revision · {totals.passedCriteria}/{totals.criteria} ACs passing · {totals.testedRisks}/{totals.risks} risks verified</p>
    </div>}
    {!visible.length&&<p>No matching requirements.</p>}
    {visible.map(row=><details key={row.requirement.id}>
      <summary><strong>{code(row.requirement.id)} · {row.requirement.title}</strong><span data-result={row.status}>{row.status}</span></summary>
      <div className="stageCard">
        <h3>Acceptance criteria</h3>
        {!row.criteria.length && <p>No structured acceptance criteria.</p>}
        {row.legacy&&<p>Legacy criteria text needs structured coverage.</p>}
        {row.criteria.map(({item,status,cases})=><p key={item.id}>AC-{item.id} · {item.text||item.then} · {status} · {cases.length} linked cases</p>)}
        {!!row.risks.length&&<h3>Risk verification</h3>}
        {row.risks.map(({item,status,cases})=><p key={item.id}>R-{item.id} · {item.title} · {status} · {cases.length} linked cases</p>)}
        {!!row.cases.length&&<h3>Test cases</h3>}
        {row.cases.map(({test,status})=><p key={test.id}>TC-{test.id} · {test.title} · {status}</p>)}
      </div>
    </details>)}
  </section>;
}
