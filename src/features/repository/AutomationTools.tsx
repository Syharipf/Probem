import { useState } from "react";
import { Download, ScanLine } from "lucide-react";
import type { Case } from "../../workspace";
import { browserDownload } from "../StageDownloads";
import { canTest, type StageProps } from "../stage";
import { Picker } from "../requirements/Picker";
import { matchesCaseVersion } from "../caseTypes";

type Marker = { key: string; path: string; line: number };
type Scan = { matches: Marker[]; commit?: string; truncated?: boolean };

function scaffold(test: Case, steps: string) {
  const key = btoa(Array.from(new TextEncoder().encode(test.key), byte=>String.fromCharCode(byte)).join(""))
    .replaceAll("+","-").replaceAll("/","_").replace(/=+$/,"");
  const quote = JSON.stringify;
  return [
    'import { test } from "@playwright/test";',
    ...(!/[\r\n]/.test(test.key) ? ["// probem-key: "+test.key] : []),
    "",
    "test.fixme("+quote(test.title+" [probem-key="+key+"]")+", async () => {",
    ...steps.split(/\r?\n/).filter(Boolean).map(step=>"  await test.step("+quote(step)+", async () => { /* Add the interaction and assertion. */ });"),
    "  // Expected: "+test.expected.replace(/[\r\n\u2028\u2029]/g," "),
    "});",
    "",
  ].join("\n");
}

export function AutomationTools({w:{state},file,role,busy}:StageProps) {
  const [scan,setScan] = useState<Scan>();
  const [selected,select] = useState("");
  const [error,fail] = useState("");
  const [working,setWorking] = useState(false);
  const test = state.cases.find(test=>String(test.id)===selected);
  const markerMap = new Map<string,Marker[]>();
  for(const marker of scan?.matches??[]) {
    const existing=markerMap.get(marker.key)??[];
    existing.push(marker); markerMap.set(marker.key,existing);
  }
  const catalog = state.catalog?.scripts ?? [];
  const mismatches = [...markerMap].filter(([key,markers])=>markers.length>1 || !state.cases.some(test=>test.key===key));
  const unmapped = state.cases.filter(test=>!catalog.some(row=>row.cases?.split(",").includes(String(test.id))) && !markerMap.has(test.key));
  async function run(action:()=>Promise<void>) {
    fail(""); setWorking(true);
    try { await action(); } catch(error) { fail(String(error)); }
    finally { setWorking(false); }
  }
  return <section className="stageCard automationTools">
    <h2>Automation mappings</h2>
    <div className="reqButtons">
      <button type="button" disabled={!file || !canTest(role) || busy || working}
        onClick={()=>void run(async()=>{const result=await file?.<Scan>("automation_scan"); if(result)setScan(result);})}>
        <ScanLine /> Scan project mappings
      </button>
      {scan && <small role="status">{scan.matches.length} markers{scan.truncated && " · Scan limit reached"}{scan.commit && " · Commit "+scan.commit.slice(0,12)}</small>}
    </div>
    {error && <p role="alert">{error}</p>}
    {mismatches.length>0 && <details><summary>{mismatches.length} duplicate or unmatched keys</summary>
      {mismatches.map(([key,markers])=><p key={key}>{key} · {markers.length>1?"Duplicate":"No matching test case"}</p>)}
    </details>}
    {unmapped.length>0 && <details><summary>{unmapped.length} cases without a script mapping</summary>
      {unmapped.map(test=><p key={test.id}>TC-{test.id} · {test.title}</p>)}
    </details>}
    {!!state.cases.length && <div className="reqToolbar">
      <Picker label="Scaffold case" placeholder="Choose a test case" clear searchable value={selected}
        options={state.cases.map(test=>String(test.id))} display={id=>state.cases.find(test=>String(test.id)===id)?.title??id} onChange={select} />
      <button type="button" disabled={!test || working} onClick={()=>{
        if (test) browserDownload("tc-"+test.id+".spec.ts",scaffold(test,test.steps??state.catalog?.caseDetails?.find(row=>row.id===String(test.id))?.notes??""),"text/plain");
      }}><Download /> Download Playwright scaffold</button>
    </div>}
    {state.cases.filter(test=>markerMap.has(test.key)||catalog.some(row=>row.cases?.split(",").includes(String(test.id)))).map(test=>{
      const measured=state.attempts.filter(a=>a.case===test.id && a.source!=="manual"&&matchesCaseVersion(test,a));
      const latest=measured.at(-1);
      const recent=measured.filter(a=>a.build===latest?.build).slice(-8);
      return <details key={test.id}>
        <summary>TC-{test.id} · {test.title} · {latest?.status??"Not run"}
          {recent.some(a=>a.status==="pass")&&recent.some(a=>a.status==="fail")&&" · Mixed outcomes (potentially flaky)"}
        </summary>
        {latest && <p>{latest.build||"Unknown build"}{latest.durationMs!=null&&" · "+(latest.durationMs/1000)+" s"}</p>}
        {(markerMap.get(test.key)??[]).map(marker=><div className="reqButtons" key={marker.path+":"+marker.line}>
          <code>{marker.path}:{marker.line}</code>
          <button type="button" disabled={!file||working} onClick={()=>void run(async()=>{
            await file?.("automation_open",{path:marker.path,line:marker.line});
          })}>Open in VS Code</button>
        </div>)}
      </details>;
    })}
  </section>;
}
