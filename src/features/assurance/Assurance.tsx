import { useEffect, useMemo, useState } from "react";
import { ArrowDownToLine, Check, CircleHelp, FilePlus2, GitBranch, Plus, ShieldCheck } from "lucide-react";
import type { Payload } from "../../workspace";
import { canApprove, canTest, type StageProps } from "../stage";
import { AssuranceEditor } from "./Editor";
import { renderDiagramSvg } from "./Diagram";
import { draftFromRequirement, draftFromTemplate, emptyAssurance, reuseBranch } from "./drafts";
import { exportAssurancePdf, exportSacm, type AssuranceExport } from "./exports";
import { sourceOptions, type AssuranceCase, type AssuranceCaseStatus, type AssuranceSnapshot } from "./model";
import { templates } from "./templateCatalog";
import "./assurance.css";

const pageNames: Record<string, string> = {
  "Assurance Overview":"Overview", "Assurance Editor":"Editor", "Assurance Evidence Links":"Evidence Links",
  "Assurance Gaps":"Gaps", "Assurance Review":"Review", "Assurance Templates":"Templates", "Assurance Snapshots":"Snapshots",
};
const saveFile = (name: string, content: BlobPart, type: string) => {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const anchor = document.createElement("a");
  anchor.href = url; anchor.download = name; anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};
const fileStem = (title: string) => title.trim().toLocaleLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 72) || "assurance-case";
const dateLabel = (value?: string) => value ? new Date(value).toLocaleString() : "Not recorded";

function snapshotDiff(before:AssuranceSnapshot,after:AssuranceSnapshot) {
  const oldNodes = new Map(before.graph.nodes.map(node => [node.id,node]));
  const newNodes = new Map(after.graph.nodes.map(node => [node.id,node]));
  const added = after.graph.nodes.filter(node => !oldNodes.has(node.id));
  const removed = before.graph.nodes.filter(node => !newNodes.has(node.id));
  const edited = after.graph.nodes.filter(node => oldNodes.has(node.id) && JSON.stringify(oldNodes.get(node.id)) !== JSON.stringify(node));
  const oldEdges = new Map(before.graph.edges.map(edge => [JSON.stringify(edge),edge]));
  const newEdges = new Map(after.graph.edges.map(edge => [JSON.stringify(edge),edge]));
  const edgesAdded = after.graph.edges.filter(edge => !oldEdges.has(JSON.stringify(edge)));
  const edgesRemoved = before.graph.edges.filter(edge => !newEdges.has(JSON.stringify(edge)));
  const statusChanges = after.graph.nodes.flatMap(node => {
    const previous = before.summary.nodes[node.id]?.status, current = after.summary.nodes[node.id]?.status;
    return previous && current && previous !== current ? [`${node.code ?? node.kind} · ${previous} → ${current}`] : [];
  });
  return { added, removed, edited, edgesAdded, edgesRemoved, statusChanges,
    status:before.summary.status !== after.summary.status, build:before.build !== after.build };
}

function currentExport(item: AssuranceCase, assessment: AssuranceCaseStatus | undefined, state: StageProps["w"]["state"]): AssuranceExport {
  return { ...item, id:item.id, build:state.build, revision:state.revision, exportedAt:new Date().toISOString(), assessment };
}

function downloadPdf(model: AssuranceExport, project: string) {
  void exportAssurancePdf(model, project).then(encoded => {
    const binary = atob(encoded), bytes = Uint8Array.from(binary, char => char.charCodeAt(0));
    saveFile(fileStem(model.title) + ".pdf", bytes, "application/pdf");
  });
}

function Status({ value }: { value?: string }) {
  return <span className="assuranceStatus" data-status={value ?? "Undeveloped"}>{value ?? "Undeveloped"}</span>;
}

function Metrics({ rows }: { rows: AssuranceCaseStatus[] }) {
  const nodes = rows.flatMap(row => Object.values(row.nodes));
  const count = (status: string) => nodes.filter(node => node.status === status).length;
  return <div className="assuranceMetrics" aria-label="Assurance case status counts">
    {(["Supported", "Accepted", "Undeveloped", "Stale", "Challenged", "Failed"] as const).map(status =>
      <div key={status}><Status value={status} /><strong>{count(status)}</strong></div>)}
  </div>;
}

export function Assurance(props: StageProps) {
  const { w, page, role, act, busy, guarded, go } = props;
  const state = w.state;
  const cases = state.assurance?.cases ?? [];
  const assessments = state.assuranceSummary?.cases ?? [];
  const [activeId, setActiveId] = useState(cases[0]?.id ?? "");
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [label, setLabel] = useState("");
  const [compareId, setCompareId] = useState("");
  const [selectedNode, setSelectedNode] = useState("");
  const item = cases.find(row => row.id === activeId) ?? cases.find(row => !row.archived) ?? cases[0];
  const assessment = item && assessments.find(row => row.id === item.id);
  const editable = canTest(role) && !guarded && !busy && !item?.archived;
  const lead = canApprove(role) && !guarded && !busy && !item?.archived;
  const activeTitle = pageNames[page] ?? "Overview";
  const stats = useMemo(() => ({
    supported:assessments.filter(row => row.status === "Supported").length,
    gaps:assessments.reduce((sum, row) => sum + row.gaps, 0),
    approved:assessments.filter(row => row.approved).length,
  }), [assessments]);
  useEffect(() => { if (!cases.some(row => row.id === activeId)) setActiveId(cases.find(row => !row.archived)?.id ?? cases[0]?.id ?? ""); }, [cases, activeId]);

  async function command(action: string, data: Payload = {}) {
    setError(""); setNotice("");
    try {
      if (await act("assurance", { action, caseId:item?.id, ...data })) setNotice("Saved");
      else setError("The action could not be saved. Reload the workspace and try again.");
    } catch (failure) { setError(String(failure)); }
  }
  async function createDraft(title: string, graph = emptyAssurance(title)) {
    const id = crypto.randomUUID(); setError(""); setNotice("");
    try {
      if (await act("assurance", { action:"save", caseId:id, draft:graph })) {
        setActiveId(id); setNotice("Draft created. Review every generated claim and link current evidence before approval.");
        go("Assurance Editor");
      } else setError("The draft could not be saved.");
    } catch (failure) { setError(String(failure)); }
  }
  function exportModel(target: AssuranceCase, summary?: AssuranceCaseStatus) {
    return currentExport(target, summary, state);
  }
  function openNode(id: string) { setSelectedNode(id); go("Assurance Editor"); }
  async function archiveCase(caseId:string, archived:boolean) {
    if (archived && !window.confirm("Archive this assurance case? Its history and snapshots will remain available.")) return;
    setError(""); setNotice("");
    try {
      if (await act("assurance",{action:"archive",caseId,archived})) setNotice(archived ? "Case archived" : "Case restored");
      else setError("The case change could not be saved.");
    } catch (failure) { setError(String(failure)); }
  }

  const heading = <header className="assuranceHeader">
    <div><div className="assuranceEyebrow">Assurance Case · {activeTitle}</div><h1>{activeTitle}</h1>
      <p>Build a reviewable argument from project requirements, test results, and release context.</p></div>
    {item && <label>Case<select aria-label="Current assurance case" value={item.id} onChange={event => setActiveId(event.target.value)}>
      {cases.map(row => <option key={row.id} value={row.id}>{row.archived ? "Archived · " : ""}{row.title}</option>)}
    </select></label>}
  </header>;

  if (page === "Assurance Editor") {
    return <section className="assurancePage">{heading}{error && <p role="alert" className="assuranceNotice error">{error}</p>}{notice && <p role="status" className="assuranceNotice">{notice}</p>}
      {item ? <AssuranceEditor stage={props} item={item} assessment={assessment} initialNodeId={selectedNode} /> : <Empty create={createDraft} go={go} />}
    </section>;
  }

  let body;
  if (page === "Assurance Overview") {
    body = <>
      <div className="assuranceOverviewGrid">
        <article><span>Cases</span><strong>{cases.filter(row => !row.archived).length}</strong><small>Draft and active arguments</small></article>
        <article><span>Supported</span><strong>{stats.supported}</strong><small>Current claims with complete support</small></article>
        <article><span>Open gaps</span><strong>{stats.gaps}</strong><small>Accepted gaps remain visible here</small></article>
        <article><span>Approved</span><strong>{stats.approved}</strong><small>Current root reviews</small></article>
      </div>
      <Metrics rows={assessments.filter(row => !row.archived)} />
      <section className="assurancePanel assuranceCasesPanel"><div className="assurancePanelHeading"><div><h2>Assurance cases</h2><p>Drafts stay informational until a QA Lead reviews the root claim.</p></div>
        {editable && <button className="primary" type="button" onClick={() => void createDraft("New assurance case")}><Plus />New case</button>}</div>
        {cases.length ? <div className="assuranceCaseList">{cases.map(row => {
          const result = assessments.find(entry => entry.id === row.id);
          return <article key={row.id} data-archived={row.archived || undefined}>
            <div><h3>{row.title}</h3><p>{row.description || "No scope statement yet."}</p><small>{row.nodes.length} elements · {row.edges.length} relationships · {row.snapshots?.length ?? 0} snapshots</small></div>
            <Status value={result?.status} /><span>{result?.gaps ?? row.nodes.length} gaps</span>
            <div className="assuranceCaseActions">
              <button type="button" onClick={() => { setActiveId(row.id); go("Assurance Editor"); }}>Open editor</button>
              {lead && <button type="button" onClick={() => void archiveCase(row.id,!row.archived)}>{row.archived ? "Restore" : "Archive"}</button>}
            </div>
          </article>;
        })}</div> : <Empty create={createDraft} go={go} />}
      </section>
      <div className="assuranceDefinition"><CircleHelp /><p><strong>Supported is calculated from current linked evidence.</strong> It does not mean a person approved the argument. A gate can require both.</p></div>
      {lead && <GatePolicy stage={props} cases={cases} />}
      {item?.history?.length ? <section className="assurancePanel"><h2>Recent case history</h2><ol className="assuranceHistory">{item.history.slice().reverse().slice(0,12).map((event,index)=><li key={event.id ?? event.at+event.action+index}><span>{event.action}</span><p>{event.detail || "Case updated"}</p><small>{event.actor} · {dateLabel(event.at)}</small></li>)}</ol></section> : null}
    </>;
  } else if (page === "Assurance Evidence Links") {
    const links = item?.nodes.flatMap(node => (node.refs ?? []).map(ref => ({ node, ref, source:sourceOptions(state, node.kind).find(option => option.ref.kind === ref.kind && option.ref.id === ref.id && option.ref.requirementId === ref.requirementId && option.ref.attachmentId === ref.attachmentId) }))) ?? [];
    body = <section className="assurancePanel"><h2>Evidence and source links</h2><p>Each row points to the current project record. A changed source appears as stale until it is reviewed and rebound.</p>
      {links.length ? <div className="assuranceTableWrap scrollRegion" role="region" aria-label="Evidence and source links" tabIndex={0}><table><thead><tr><th scope="col">Element</th><th scope="col">Source</th><th scope="col">Assessment</th><th scope="col">Actions</th></tr></thead><tbody>{links.map(({node,ref,source}, index) => {
        const status = assessment?.nodes[node.id];
        return <tr key={`${node.id}-${index}`}><td>{node.code} · {node.title}</td><td>{source?.label ?? `${ref.kind} · ${ref.id}`}</td><td><Status value={status?.status} /> <small>{status?.reason}</small></td>
          <td><button type="button" onClick={() => openNode(node.id)}>Open element</button>{source?.page && <button type="button" onClick={() => go(source.page!)}>Open source</button>}</td></tr>;
      })}</tbody></table></div> : <div className="assuranceEmpty"><h3>No source links yet</h3><p>Link requirements, criteria, risks, test attempts, documents, environments, and devices from the Editor.</p><button onClick={() => go("Assurance Editor")}>Open editor</button></div>}
    </section>;
  } else if (page === "Assurance Gaps") {
    const gaps = item?.nodes.map(node => ({ node, result:assessment?.nodes[node.id] })).filter(row => row.result && row.result.status !== "Supported") ?? [];
    body = <section className="assurancePanel"><div className="assurancePanelHeading"><div><h2>Gaps and challenges</h2><p>Each item names its current cause. Follow it to the element or source record to resolve it.</p></div><Status value={assessment?.status} /></div>
      {gaps.length ? <div className="assuranceGapList">{gaps.map(({node,result}) => <article key={node.id} data-status={result?.status}>
        <div className="assuranceGapTop"><span>{node.code} · {node.kind}</span><Status value={result?.status} />{result?.approved && <span className="assuranceApproved"><Check />Approved branch</span>}</div>
        <h3>{node.title}</h3><p>{result?.reason || "This element needs current support."}</p>
        {result?.warnings?.map(warning => <small key={warning}>{warning}</small>)}
        <div className="assuranceGapActions"><button type="button" onClick={() => openNode(node.id)}>Review element</button>
          {lead && result && result.status !== "Accepted" && <button type="button" onClick={() => { setSelectedNode(node.id); go("Assurance Review"); }}>Record acceptance</button>}
          {["pm", "owner"].includes(role) && item?.acceptances?.some(entry => entry.nodeId === node.id && !entry.invalidatedAt && Date.parse(entry.until) > Date.now()) && <button type="button" onClick={() => { setSelectedNode(node.id); go("Assurance Review"); }}>Endorse acceptance</button>}
        </div>
      </article>)}</div> : <div className="assuranceEmpty"><h3>No active gaps</h3><p>Every element in the selected case currently has support.</p></div>}
    </section>;
  } else if (page === "Assurance Review") {
    body = <Review item={item} assessment={assessment} role={role} busy={busy || guarded || !!item?.archived} act={command} initialNode={selectedNode} />;
  } else if (page === "Assurance Templates") {
    const requirements = state.requirements.filter(row => !row.archived);
    body = <>
      <section className="assurancePanel"><div className="assurancePanelHeading"><div><h2>Argument templates</h2><p>Templates create reviewable drafts. They do not claim that the project has passed these checks.</p></div></div>
        <div className="assuranceTemplateGrid">{templates.map(template => <article key={template.title}>
          <div className="assuranceTemplateIcon"><ShieldCheck /></div><h3>{template.title}</h3><p>{template.description}</p><small>{template.goals.length} starting claims · all evidence starts unlinked</small>
          <button className="primary" type="button" disabled={!editable} onClick={() => void createDraft(template.title, draftFromTemplate(template))}><FilePlus2 />Create draft</button>
        </article>)}</div>
      </section>
      <section className="assurancePanel"><h2>Start from project data</h2><p>Generate a Draft from a requirement’s acceptance criteria or risks.</p>
        <div className="assuranceRequirementDrafts">{requirements.length ? requirements.map(requirement => <article key={requirement.id}>
          <div><h3>REQ-{String(requirement.id).padStart(3,"0")} · {requirement.title}</h3><small>{requirement.criteria?.length ?? 0} acceptance criteria · {requirement.risks?.length ?? 0} risks</small></div>
          <button disabled={!editable || !(requirement.criteria?.length)} onClick={() => void createDraft(requirement.title, draftFromRequirement(requirement,"criteria"))}>Draft from ACs</button>
          <button disabled={!editable || !(requirement.risks?.length)} onClick={() => void createDraft(requirement.title, draftFromRequirement(requirement,"risks"))}>Draft from risks</button>
        </article>) : <div className="assuranceEmpty">No active requirements are available.</div>}</div>
      </section>
      <ReuseBranch cases={cases} editable={editable} create={createDraft} />
    </>;
  } else {
    body = <Snapshots stage={props} item={item} assessment={assessment} label={label} setLabel={setLabel} compareId={compareId} setCompareId={setCompareId} exportModel={exportModel} />;
  }

  return <section className="assurancePage">{heading}{error && <p role="alert" className="assuranceNotice error">{error}</p>}{notice && <p role="status" className="assuranceNotice">{notice}</p>}{body}</section>;
}

function Empty({ create, go }: { create:(title:string, graph?:ReturnType<typeof emptyAssurance>)=>Promise<void>; go:(page:string)=>void }) {
  return <div className="assuranceEmpty"><GitBranch /><h2>Start an assurance argument</h2><p>Set a bounded release claim, add the strategy and context, then link evidence as it becomes available.</p>
    <div><button className="primary" type="button" onClick={() => void create("Release assurance case")}>Create a blank draft</button><button type="button" onClick={() => go("Assurance Templates")}>Browse templates</button></div></div>;
}

function ReuseBranch({ cases, editable, create }: { cases:AssuranceCase[]; editable:boolean; create:(title:string,graph?:ReturnType<typeof emptyAssurance>)=>Promise<void> }) {
  const [sourceId,setSourceId] = useState("");
  const source = cases.find(row => row.id === sourceId);
  const goals = source?.nodes.filter(node => node.kind === "Goal") ?? [];
  const [goalId,setGoalId] = useState("");
  const goal = goals.find(node => node.id === goalId);
  useEffect(() => { setGoalId(goals[0]?.id ?? ""); },[sourceId]);
  if (!cases.some(row => row.nodes.some(node => node.kind === "Goal"))) return null;
  return <section className="assurancePanel"><h2>Reuse an argument branch</h2><p>Copy a prior Goal branch into a new Draft. Old execution evidence is removed and must be linked again for this release.</p>
    <div className="assuranceEditFields"><label>Source case<select value={sourceId} onChange={event => setSourceId(event.target.value)}><option value="">Choose a case</option>{cases.filter(row => !row.archived).map(row => <option key={row.id} value={row.id}>{row.title}</option>)}</select></label>
      <label>Branch to copy<select value={goalId} disabled={!goals.length} onChange={event => setGoalId(event.target.value)}><option value="">Choose a Goal</option>{goals.map(node => <option key={node.id} value={node.id}>{node.code} · {node.title}</option>)}</select></label></div>
    <button className="primary" type="button" disabled={!editable || !source || !goal} onClick={() => {if (source && goal) void create(goal.title,reuseBranch(source,goal.id));}}>Copy as new draft</button>
  </section>;
}

function GatePolicy({ stage, cases }: { stage:StageProps; cases:AssuranceCase[] }) {
  const selected = stage.w.state.assuranceSummary?.gate.caseIds ?? [];
  const [ids, setIds] = useState<string[]>(selected);
  useEffect(() => setIds(selected), [selected.join("|")]);
  const dirty = ids.join("|") !== selected.join("|");
  return <section className="assurancePanel assuranceGatePolicy"><h2>Release gate</h2><p>Optional by default. Select cases only when Assurance Case should block the Closure Go decision.</p>
    <div className="assuranceChecklist">{cases.filter(row => !row.archived).map(row => <label key={row.id}><input type="checkbox" disabled={!canApprove(stage.role) || stage.busy || stage.guarded} checked={ids.includes(row.id)} onChange={event => setIds(current => event.target.checked ? [...current,row.id] : current.filter(id => id !== row.id))} />{row.title}</label>)}</div>
    <button className="primary" type="button" disabled={!canApprove(stage.role) || stage.busy || stage.guarded || !dirty} onClick={() => void stage.act("assurance",{action:"policy",caseIds:ids})}>Save gate policy</button>
    <small>{stage.w.state.assuranceSummary?.gate.reason ?? "No case is currently selected."}</small>
  </section>;
}

function Review({ item, assessment, role, busy, act, initialNode }: { item?:AssuranceCase; assessment?:AssuranceCaseStatus; role:string; busy:boolean; act:(action:string,data?:Payload)=>Promise<void>; initialNode:string }) {
  const [nodeId,setNodeId] = useState(initialNode);
  const [text,setText] = useState("");
  const [until,setUntil] = useState("");
  const [replies,setReplies] = useState<Record<string,string>>({});
  useEffect(() => setNodeId(initialNode || item?.rootId || ""),[initialNode,item?.id,item?.rootId]);
  if (!item) return <div className="assuranceEmpty"><h2>No case to review</h2><p>Create or select a case before reviewing it.</p></div>;
  const node = item.nodes.find(row => row.id === nodeId) ?? item.nodes.find(row => row.id === item.rootId)!;
  const nodeStatus = assessment?.nodes[node.id];
  const accepted = item.acceptances?.filter(entry => entry.nodeId === node.id && !entry.invalidatedAt && Date.parse(entry.until) > Date.now()).at(-1);
  const comments = item.comments?.filter(entry => entry.nodeId === node.id) ?? [];
  const objections = item.objections?.filter(entry => entry.nodeId === node.id) ?? [];
  const savedApproval = item.approvals?.filter(entry => entry.nodeId === node.id && !entry.invalidatedAt).at(-1);
  const approval = nodeStatus?.approved ? savedApproval : undefined;
  const lead = canApprove(role) && !busy;
  const mayComment = (canTest(role) || role === "developer") && !busy;
  async function submit(action:string, extra:Payload = {}) {
    if (!text.trim()) return;
    await act(action,{nodeId:node.id,text:text.trim(),...extra});
    setText("");
  }
  const sorted = [...item.nodes].sort((a,b) => (a.code ?? "").localeCompare(b.code ?? "",undefined,{numeric:true}));
  return <div className="assuranceReviewLayout">
    <section className="assurancePanel"><div className="assurancePanelHeading"><div><h2>Branch review</h2><p>Review each branch and record the evidence or decision that supports the release claim.</p></div><Status value={assessment?.status} /></div>
      <label>Argument element<select value={node.id} onChange={event => setNodeId(event.target.value)}>{sorted.map(row => <option key={row.id} value={row.id}>{row.code} · {row.kind} · {row.title}</option>)}</select></label>
      <div className="assuranceReviewClaim"><div><span>{node.code} · {node.kind}</span><Status value={nodeStatus?.status} /></div><h3>{node.title}</h3><p>{node.description || "No rationale recorded."}</p><p>{nodeStatus?.reason || "Current links support this element."}</p></div>
      {approval && <p className="assuranceReviewRecord"><Check /> Approved by {approval.actor} · {dateLabel(approval.at)}<br />{approval.text}</p>}
      {lead && nodeStatus?.status === "Supported" && <button className="primary" type="button" onClick={() => void act("approve",{nodeId:node.id,text:"Reviewed argument and linked evidence"})}><Check />Approve this branch</button>}
      {lead && node.kind === "Solution" && node.refs?.some(ref => ref.kind === "document" || ref.kind === "deliverable") && <button type="button" disabled={busy} onClick={() => void act("verifyEvidence",{nodeId:node.id,text:"Reviewed linked document evidence"})}>Verify linked document</button>}
      {lead && nodeStatus && nodeStatus.status !== "Supported" && nodeStatus.status !== "Accepted" && <form className="assuranceActionForm" onSubmit={event => {event.preventDefault();void submit("accept",{until:new Date(until).toISOString()});}}>
        <h3>Accept a remaining gap</h3><p>The gap stays visible on this node and its parent. Record a reason and expiry; PM endorsement can be added below.</p>
        <label>Reason<textarea required maxLength={4096} rows={3} value={text} onChange={event => setText(event.target.value)} /></label>
        <label>Expires<input required type="datetime-local" value={until} onChange={event => setUntil(event.target.value)} /></label>
        <button disabled={busy || !text.trim() || !until || Date.parse(until) <= Date.now()}>Record acceptance</button>
      </form>}
      {accepted && <div className="assuranceAcceptance"><h3>Active gap acceptance</h3><p>{accepted.text}</p><small>Accepted by {accepted.actor} · expires {dateLabel(accepted.until)}</small>
        {!!accepted.endorsements?.length && <ul>{accepted.endorsements.map(row => <li key={row.id}>Endorsed by {row.actor} · {dateLabel(row.at)} · {row.text}</li>)}</ul>}
        {["pm", "owner"].includes(role) && !accepted.endorsements?.length && <button type="button" disabled={busy} onClick={() => void act("endorse",{nodeId:node.id,text:"Reviewed and endorsed this time-limited acceptance"})}>Endorse acceptance</button>}
      </div>}
      <h3>Challenges</h3>{objections.length ? objections.map(objection => <article className="assuranceObjection" key={objection.id}>
        <p><strong>{objection.actor}</strong> · {dateLabel(objection.at)}</p><p>{objection.text}</p>
        {!!objection.replies?.length && <ul>{objection.replies.map(reply => <li key={reply.id}><strong>{reply.actor}</strong> · {reply.text}</li>)}</ul>}
        {objection.resolution && <p className="assuranceResolution">Resolved by {objection.resolution.actor}: {objection.resolution.text}</p>}
        {mayComment && !objection.resolution && <div className="assuranceReviewActions"><button type="button" disabled={!replies[objection.id]?.trim() || busy} onClick={() => void act("respond",{objectionId:objection.id,nodeId:node.id,text:replies[objection.id].trim()}).then(() => setReplies(current => ({...current,[objection.id]:""})))}>Reply</button>
          {lead && <button type="button" disabled={busy} onClick={() => void act("resolve",{objectionId:objection.id,nodeId:node.id,text:"Challenge reviewed and resolved"})}>Resolve challenge</button>}
          <input aria-label="Reply to challenge" value={replies[objection.id] ?? ""} onChange={event => setReplies(current => ({...current,[objection.id]:event.target.value}))} /></div>}
      </article>) : <p>No open challenges for this element.</p>}
      {savedApproval && !approval && <p className="assuranceStaleReview">A previous approval is no longer current. Review this branch again after resolving its changed evidence.</p>}
      {mayComment && <form className="assuranceActionForm" onSubmit={event => event.preventDefault()}><label>Comment or challenge details<textarea rows={2} maxLength={4096} value={text} onChange={event => setText(event.target.value)} /></label>
        <div className="assuranceReviewActions"><button type="button" disabled={!text.trim() || busy} onClick={() => void submit("comment")}>Add comment</button>
          {canTest(role) && <button type="button" disabled={!text.trim() || busy} onClick={() => {if (window.confirm("Open a challenge for this element? Its status will become Challenged until a QA Lead resolves it.")) void submit("object");}}>Raise a challenge</button>}</div></form>}
      {comments.length > 0 && <ul className="assuranceComments">{comments.map(row => <li key={row.id}><strong>{row.actor}</strong> · {dateLabel(row.at)}<p>{row.text}</p></li>)}</ul>}
    </section>
    <aside className="assurancePanel assuranceReviewIndex"><h2>Review status</h2>{sorted.map(row => <button type="button" key={row.id} aria-pressed={node.id === row.id} onClick={() => setNodeId(row.id)}><span>{row.code} · {row.title}</span><Status value={assessment?.nodes[row.id]?.status} />{assessment?.nodes[row.id]?.approved && <Check aria-label="Approved" />}</button>)}</aside>
  </div>;
}

function Snapshots({ stage, item, assessment, label, setLabel, compareId, setCompareId, exportModel }: {
  stage:StageProps; item?:AssuranceCase; assessment?:AssuranceCaseStatus; label:string; setLabel:(value:string)=>void;
  compareId:string; setCompareId:(value:string)=>void; exportModel:(item:AssuranceCase,summary?:AssuranceCaseStatus)=>AssuranceExport;
}) {
  const snapshots = item?.snapshots ?? [];
  const [selected,setSelected] = useState("");
  const current = snapshots.find(row => row.id === selected) ?? snapshots.at(-1);
  const previous = snapshots.find(row => row.id === compareId);
  const changed = current && previous ? snapshotDiff(previous,current) : undefined;
  async function freeze(event:React.FormEvent) {
    event.preventDefault();
    if (!label.trim() || !item) return;
    if (await stage.act("assurance",{action:"freeze",caseId:item.id,label:label.trim()})) setLabel("");
  }
  return <>
    <section className="assurancePanel"><div className="assurancePanelHeading"><div><h2>Release snapshots</h2><p>Freeze an immutable graph, status assessment, review record, and source labels for this revision and build.</p></div></div>
      {canApprove(stage.role) && <form className="assuranceFreeze" onSubmit={event => void freeze(event)}><label>Snapshot label<input required maxLength={256} value={label} onChange={event => setLabel(event.target.value)} placeholder="Release 2.4 · Staging" /></label><button className="primary" disabled={stage.busy || stage.guarded || !label.trim()}><ShieldCheck />Freeze snapshot</button></form>}
      {snapshots.length ? <div className="assuranceSnapshotGrid">{snapshots.slice().reverse().map(snapshot => <article key={snapshot.id} data-selected={current?.id === snapshot.id || undefined}>
        <div><h3>{snapshot.label}</h3><Status value={snapshot.summary.status} /></div><p>Build {snapshot.build || "not set"} · revision {snapshot.revision}</p><small>{dateLabel(snapshot.at)} · {snapshot.graph.nodes.length} elements · {snapshot.graph.edges.length} links</small>
        <button type="button" onClick={() => setSelected(snapshot.id)}>Inspect snapshot</button><button type="button" onClick={() => { const model={...snapshot.graph,id:item?.id ?? snapshot.id,build:snapshot.build,revision:snapshot.revision,exportedAt:snapshot.at,assessment:snapshot.summary,approvals:snapshot.approvals,acceptances:snapshot.acceptances,objections:snapshot.objections,comments:snapshot.comments};saveFile(fileStem(snapshot.label)+".json",JSON.stringify({...model,snapshot},null,2),"application/json"); }}>Export snapshot JSON</button>
      </article>)}</div> : <div className="assuranceEmpty"><h3>No snapshots</h3><p>Freeze a reviewed case when its release claim and evidence are ready to retain.</p></div>}
    </section>
    {snapshots.length > 1 && <section className="assurancePanel"><h2>Compare snapshots</h2><div className="assuranceEditFields"><label>Compare with<select value={compareId} onChange={event => setCompareId(event.target.value)}><option value="">Choose a snapshot</option>{snapshots.filter(row => row.id !== current?.id).map(row => <option key={row.id} value={row.id}>{row.label} · {dateLabel(row.at)}</option>)}</select></label></div>
      {changed && <div className="assuranceDiff"><span>Elements · {changed.added.length} added · {changed.removed.length} removed · {changed.edited.length} edited</span><span>Relationships · {changed.edgesAdded.length} added · {changed.edgesRemoved.length} removed</span><span>Status {changed.status ? `${previous?.summary.status} → ${current?.summary.status}` : current?.summary.status}</span><span>Build {changed.build ? `${previous?.build || "—"} → ${current?.build || "—"}` : current?.build || "—"}</span>
        {[...changed.added.map(node=>`Added ${node.code ?? "element"} · ${node.title}`),...changed.removed.map(node=>`Removed ${node.code ?? "element"} · ${node.title}`),...changed.edited.map(node=>`Changed ${node.code ?? "element"} · ${node.title}`),...changed.statusChanges.map(value=>`Status changed · ${value}`),...changed.edgesAdded.map(edge=>`Added ${edge.kind} · ${edge.from} → ${edge.to}`),...changed.edgesRemoved.map(edge=>`Removed ${edge.kind} · ${edge.from} → ${edge.to}`)].slice(0,24).map((entry,index)=><small key={entry+index}>{entry}</small>)}
      </div>}
    </section>}
      {current && item && <section className="assurancePanel"><h2>Snapshot exports</h2><p>{current.label} · {current.build || "No build"} · revision {current.revision}</p>
      <ExportActions model={{...current.graph,id:item.id,build:current.build,revision:current.revision,exportedAt:current.at,assessment:current.summary,approvals:current.approvals,acceptances:current.acceptances,objections:current.objections,comments:current.comments}} />
    </section>}
    {item?.history?.length ? <section className="assurancePanel"><h2>Case history</h2><ol className="assuranceHistory">{item.history.slice().reverse().map((event,index)=><li key={event.id ?? event.at+event.action+index}><span>{event.action}</span><p>{event.detail || "Case updated"}</p><small>{event.actor} · {dateLabel(event.at)}</small></li>)}</ol></section> : null}
    {item && <section className="assurancePanel"><h2>Export current case</h2><p>Exports include the current assessment and source IDs. Review for sensitive project text before sharing.</p><ExportActions model={exportModel(item,assessment)} /></section>}
  </>;
}

function ExportActions({ model }: { model:AssuranceExport }) {
  const name = fileStem(model.title);
  return <div className="assuranceExports">
    <button type="button" onClick={() => saveFile(name+".svg",renderDiagramSvg(model,model.assessment,model.title),"image/svg+xml;charset=utf-8")}><ArrowDownToLine />SVG</button>
    <button type="button" onClick={() => saveFile(name+".json",JSON.stringify(model,null,2),"application/json")}><ArrowDownToLine />JSON</button>
    <button type="button" onClick={() => saveFile(name+".sacm.xmi",exportSacm(model),"application/xml;charset=utf-8")}><ArrowDownToLine />SACM XMI</button>
    <button type="button" onClick={() => downloadPdf(model,model.title)}><ArrowDownToLine />PDF</button>
  </div>;
}
