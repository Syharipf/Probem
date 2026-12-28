import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { AlignLeft, GitBranch, LayoutGrid, Minus, Plus, Redo2, Undo2 } from "lucide-react";
import { Picker } from "../requirements/Picker";
import { canTest } from "../stage";
import { Diagram, layoutDiagram } from "./Diagram";
import {
  referenceKey,
  sourceOptions,
  type AssuranceCase,
  type AssuranceEdge,
  type AssuranceNode,
  type AssuranceNodeKind,
  type AssurancePanelProps,
} from "./model";
import "./assurance.css";

const kinds: AssuranceNodeKind[] = ["Goal", "Strategy", "Solution", "Context", "Assumption", "Justification"];
const prefix: Record<AssuranceNodeKind, string> = { Goal:"G", Strategy:"S", Solution:"Sn", Context:"C", Assumption:"A", Justification:"J" };
const MAX_HISTORY = 60;
const MAX_COORDINATE = 50_000;
type Draft = Pick<AssuranceCase, "title" | "description" | "environmentId" | "deviceId" | "rootId" | "nodes" | "edges">;
type Timeline = { draft: Draft; previous: Draft[]; next: Draft[] };

function draftOf({ title, description, environmentId, deviceId, rootId, nodes, edges }: AssuranceCase): Draft {
  return { title, description, environmentId, deviceId, rootId, nodes, edges };
}

function canConnect(from: AssuranceNode, to: AssuranceNode, kind: AssuranceEdge["kind"], edges: AssuranceEdge[]) {
  if (from.id === to.id || edges.some(edge => edge.from === from.id && edge.to === to.id)) return false;
  if (kind === "InContextOf") return (from.kind === "Goal" || from.kind === "Strategy") &&
    (to.kind === "Context" || to.kind === "Assumption" || to.kind === "Justification");
  if (!(from.kind === "Goal" && (to.kind === "Goal" || to.kind === "Strategy" || to.kind === "Solution") ||
    from.kind === "Strategy" && to.kind === "Goal")) return false;
  const seen = new Set<string>(), pending = [to.id];
  while (pending.length) {
    const id = pending.pop()!;
    if (id === from.id) return false;
    if (seen.has(id)) continue;
    seen.add(id);
    for (const edge of edges) if (edge.from === id) pending.push(edge.to);
  }
  return true;
}

function codeOf(node: AssuranceNode, nodes: AssuranceNode[]) {
  if (node.code) return node.code;
  const numbering = new Set(nodes.filter(row => row.kind === node.kind && row.code).map(row => row.code));
  let index = 1;
  for (const row of nodes) {
    if (row.kind !== node.kind || row.code) continue;
    while (numbering.has(prefix[node.kind] + index)) index++;
    if (row.id === node.id) break;
    index++;
  }
  return prefix[node.kind] + index;
}

function nodeName(node: AssuranceNode, nodes: AssuranceNode[]) {
  return codeOf(node, nodes) + " · " + (node.title.trim() || node.kind);
}

function DiagramOutline({ draft, selected, select, folded, toggle, assessment, matches }: {
  draft: Draft;
  selected: string;
  select: (id: string) => void;
  folded: ReadonlySet<string>;
  toggle: (id: string) => void;
  assessment: AssurancePanelProps["assessment"];
  matches: (node: AssuranceNode) => boolean;
}) {
  const visited = new Set<string>();
  const lookup = new Map(draft.nodes.map(node => [node.id, node]));
  const render = (id: string, relation?: AssuranceEdge["kind"]) => {
    const node = lookup.get(id);
    if (!node) return null;
    const shared = visited.has(id);
    visited.add(id);
    const outgoing = draft.edges.filter(edge => edge.from === id);
    const state = assessment?.nodes[id];
    const closed = folded.has(id);
    return <li key={id}>
      <div className="assuranceOutlineRow">
        <button type="button" aria-pressed={id === selected} data-match={matches(node) || undefined} onClick={() => select(id)}>
          {nodeName(node, draft.nodes)}
        </button>
        <small>{[relation, shared ? "Shared branch" : node.kind, state?.status ?? (node.undeveloped ? "Undeveloped" : "")].filter(Boolean).join(" · ")}</small>
        {!shared && outgoing.length > 0 && <button type="button" aria-expanded={!closed} aria-label={(closed ? "Expand " : "Collapse ") + codeOf(node, draft.nodes)} onClick={() => toggle(id)}>{closed ? "Expand" : "Collapse"}</button>}
      </div>
      {!shared && !closed && outgoing.length > 0 && <ul>{outgoing.map(edge => render(edge.to, edge.kind))}</ul>}
    </li>;
  };
  const targets = new Set(draft.edges.map(edge => edge.to));
  const roots = [draft.rootId, ...draft.nodes.filter(node => node.id !== draft.rootId && !targets.has(node.id)).map(node => node.id)];
  return <ul className="assuranceOutline" aria-label="Assurance argument outline">{roots.map(id => render(id))}</ul>;
}

export function AssuranceEditor(props: AssurancePanelProps) {
  return <CaseEditor key={props.item.id} {...props} />;
}

function CaseEditor({ stage, item, assessment, initialNodeId }: AssurancePanelProps) {
  const { act, busy, go, guarded, role, writing } = stage;
  const state = stage.w.state;
  const editable = canTest(role) && !guarded && !item.archived;
  const incoming = useMemo(() => draftOf(item), [item]);
  const incomingSignature = JSON.stringify(incoming);
  const [timeline, setTimeline] = useState<Timeline>(() => ({ draft: incoming, previous: [], next: [] }));
  const { draft, previous, next } = timeline;
  const [base, setBase] = useState(incomingSignature);
  const seenSignature = useRef(incomingSignature);
  const submitting = useRef<string | undefined>(undefined);
  const waitingForRead = useRef(false);
  const pendingField = useRef<string | undefined>(undefined);
  const signature = JSON.stringify(draft);
  const dirty = signature !== base;
  const [staleDraft, setStaleDraft] = useState(false);
  const [selectedId, select] = useState(initialNodeId || item.rootId);
  const [nodeKind, setNodeKind] = useState<AssuranceNodeKind>("Goal");
  const [linkKind, setLinkKind] = useState<AssuranceEdge["kind"]>("SupportedBy");
  const [linkTarget, setLinkTarget] = useState("");
  const [refKey, setRefKey] = useState("");
  const [query, setQuery] = useState("");
  const [zoom, setZoom] = useState(0.82);
  const [outline, setOutline] = useState(false);
  const [folded, setFolded] = useState<ReadonlySet<string>>(() => new Set());
  const [notice, setNotice] = useState("");
  const disabled = busy || !editable || staleDraft;
  const node = draft.nodes.find(row => row.id === selectedId) ?? draft.nodes.find(row => row.id === draft.rootId);
  const positions = useMemo(() => layoutDiagram(draft), [draft]);
  const nodeStatus = node ? assessment?.nodes[node.id] : undefined;
  const references = node ? sourceOptions(state, node.kind) : [];
  const sourcesByKey = new Map(references.map(source => [source.key, source]));
  const referenceKeys = new Set(node?.refs?.map(referenceKey));
  const linkedTarget = draft.nodes.find(row => row.id === linkTarget);
  const validTargets = node ? draft.nodes.filter(to => to.id !== draft.rootId && canConnect(node, to, linkKind, draft.edges)) : [];
  const matches = (row: AssuranceNode) => !!query.trim() && `${codeOf(row, draft.nodes)} ${row.kind} ${row.title}`.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase());
  const matching = draft.nodes.filter(matches);
  const activeView = dirty ? undefined : assessment;
  const compatibleDevices = (state.catalog?.devices ?? []).filter(row => !draft.environmentId || !row.environment || row.environment === draft.environmentId);
  const environments = state.catalog?.configuration ?? [];

  useEffect(() => {
    if (incomingSignature === seenSignature.current) return;
    seenSignature.current = incomingSignature;
    const isOurSave = submitting.current === signature || waitingForRead.current;
    if (dirty && !isOurSave) {
      setStaleDraft(true);
      return;
    }
    setTimeline(old => ({ draft: incoming, previous: isOurSave ? old.previous : [], next: isOurSave ? old.next : [] }));
    setBase(incomingSignature);
    setStaleDraft(false);
    submitting.current = undefined;
    waitingForRead.current = false;
  }, [incoming, incomingSignature, dirty, signature]);
  useEffect(() => {
    if (initialNodeId && item.nodes.some(row => row.id === initialNodeId)) select(initialNodeId);
  }, [initialNodeId, item.id]);
  useEffect(() => {
    writing(dirty || staleDraft);
    return () => writing(false);
  }, [dirty, staleDraft, writing]);

  function update(change: (current: Draft) => Draft, field?: string) {
    if (disabled) return;
    const amended = change(draft);
    if (JSON.stringify(amended) === signature) return;
    const replace = field !== undefined && pendingField.current === field;
    pendingField.current = field;
    setTimeline({ draft: amended, previous: replace ? previous : [...previous, draft].slice(-MAX_HISTORY), next: [] });
    setNotice("");
  }

  function updateNode(id: string, patch: Partial<AssuranceNode>, field?: string) {
    update(current => ({ ...current, nodes: current.nodes.map(row => row.id === id ? { ...row, ...patch } : row) }), field);
  }

  function undo() {
    if (disabled || !previous.length) return;
    pendingField.current = undefined;
    setTimeline({ draft: previous[previous.length - 1], previous: previous.slice(0, -1), next: [draft, ...next] });
  }

  function redo() {
    if (disabled || !next.length) return;
    pendingField.current = undefined;
    setTimeline({ draft: next[0], previous: [...previous, draft].slice(-MAX_HISTORY), next: next.slice(1) });
  }

  function chooseNode(id: string) {
    select(id);
    setRefKey("");
    setLinkTarget("");
    pendingField.current = undefined;
  }

  function toggleBranch(id: string) {
    setFolded(old => {
      const expanded = new Set(old);
      if (expanded.has(id)) expanded.delete(id);
      else expanded.add(id);
      return expanded;
    });
  }

  function addElement() {
    const id = crypto.randomUUID();
    const element: AssuranceNode = { id, kind: nodeKind, title: "", description: "", refs: [] };
    update(current => ({ ...current, nodes: [...current.nodes, element] }));
    chooseNode(id);
  }

  function move(id: string, x: number, y: number) {
    const limit = (value:number) => Math.min(MAX_COORDINATE, Math.max(0, Math.round(value)));
    if (Number.isFinite(x) && Number.isFinite(y)) updateNode(id, { x: limit(x), y: limit(y) });
  }

  function arrange() {
    const { points } = layoutDiagram(draft, false);
    update(current => ({ ...current, nodes: current.nodes.map(row => ({ ...row, ...points.get(row.id) })) }));
    setNotice("Diagram arranged");
  }

  function reload() {
    waitingForRead.current = false;
    submitting.current = undefined;
    pendingField.current = undefined;
    setTimeline({ draft: incoming, previous: [], next: [] });
    setBase(incomingSignature);
    setStaleDraft(false);
    setNotice("");
  }

  async function save() {
    if (disabled || !dirty || !draft.title.trim() || draft.nodes.some(row => !row.title.trim()) || submitting.current) return;
    submitting.current = signature;
    pendingField.current = undefined;
    try {
      if (await act("assurance", { action: "save", caseId: item.id, draft })) {
        if (submitting.current) waitingForRead.current = true;
        setNotice("Assurance case saved");
      } else {
        submitting.current = undefined;
        waitingForRead.current = false;
      }
    } catch (error) {
      submitting.current = undefined;
      waitingForRead.current = false;
      setNotice(String(error));
    }
  }

  function keyboard(event: KeyboardEvent<HTMLElement>) {
    if (event.defaultPrevented || !(event.ctrlKey || event.metaKey) || event.altKey || !editable) return;
    const key = event.key.toLowerCase();
    if (key === "s") {
      event.preventDefault();
      void save();
    } else if ((key === "z" || key === "y") && !(event.target instanceof Element && event.target.closest("input,textarea"))) {
      event.preventDefault();
      if (key === "y" || event.shiftKey) redo();
      else undo();
    }
  }

  return <section className="assuranceEditor" aria-label="Assurance editor" onKeyDown={keyboard}>
    {item.archived && <p className="assuranceDraftHint" role="status">This case is archived and read-only. Restore it from Overview to make changes.</p>}
    <div className="assuranceEditActions">
      <label>Case title<input type="text" value={draft.title} maxLength={256} disabled={disabled}
        onChange={event => update(current => ({ ...current, title: event.target.value }), "case:title")} onBlur={() => { pendingField.current = undefined; }} /></label>
      {canTest(role) && <div className="assuranceEditToolbar">
        <button type="button" aria-label="Undo diagram edit" disabled={disabled || previous.length === 0} onClick={undo}><Undo2 />Undo</button>
        <button type="button" aria-label="Redo diagram edit" disabled={disabled || next.length === 0} onClick={redo}><Redo2 />Redo</button>
        <button type="button" disabled={busy || !dirty && !staleDraft} onClick={reload}>{staleDraft ? "Reload latest case" : "Discard edits"}</button>
        <button type="button" className="primary" disabled={disabled || !dirty || !draft.title.trim() || draft.nodes.some(row => !row.title.trim())} onClick={() => void save()}>Save case</button>
      </div>}
    </div>
    {staleDraft && <p role="alert">This case changed while you were editing. Reload the saved case before making further changes.</p>}
    <details className="assuranceScope">
      <summary>Case scope</summary>
      <label>Scope and limits<textarea rows={3} value={draft.description} maxLength={4096} disabled={disabled}
        onChange={event => update(current => ({ ...current, description: event.target.value }), "case:description")} onBlur={() => { pendingField.current = undefined; }} /></label>
      <div className="assuranceEditFields">
        <label>Environment<select value={draft.environmentId ?? ""} disabled={disabled} onChange={event => update(current => ({ ...current, environmentId: event.target.value || undefined, deviceId: undefined }))}>
          <option value="">Any environment</option>
          {environments.map(row => <option key={row.id} value={row.id}>{row.title}</option>)}
          {draft.environmentId && !environments.some(row => row.id === draft.environmentId) && <option value={draft.environmentId}>Missing environment</option>}
        </select></label>
        <label>Device or browser<select value={draft.deviceId ?? ""} disabled={disabled} onChange={event => update(current => ({ ...current, deviceId: event.target.value || undefined }))}>
          <option value="">Any device</option>
          {compatibleDevices.map(row => <option key={row.id} value={row.id}>{row.title}</option>)}
          {draft.deviceId && !compatibleDevices.some(row => row.id === draft.deviceId) && <option value={draft.deviceId}>Missing device</option>}
        </select></label>
      </div>
    </details>
    {notice && <p role="status">{notice}</p>}
    {dirty && !staleDraft && <p className="assuranceDraftHint">Save to recalculate evidence status and record these edits in history.</p>}
    <div className="assuranceEditorGrid">
      <div className="assuranceCanvasPane">
        <div className="assuranceEditToolbar assuranceViewControls" aria-label="Diagram controls">
          <button type="button" aria-pressed={!outline} onClick={() => setOutline(false)}><GitBranch />Diagram</button>
          <button type="button" aria-pressed={outline} onClick={() => setOutline(true)}><AlignLeft />Outline</button>
          {!outline && <>
            <button type="button" aria-label="Zoom out" disabled={zoom <= 0.35} onClick={() => setZoom(value => Math.max(0.35, value - 0.12))}><Minus /></button>
            <button type="button" aria-label="Reset diagram zoom" onClick={() => setZoom(0.82)}>{Math.round(100 * zoom)}%</button>
            <button type="button" aria-label="Zoom in" disabled={zoom >= 1.8} onClick={() => setZoom(value => Math.min(1.8, value + 0.12))}><Plus /></button>
            {editable && <button type="button" disabled={disabled} onClick={arrange}><LayoutGrid />Auto layout</button>}
          </>}
          {folded.size > 0 && <button type="button" onClick={() => setFolded(new Set())}>Expand all</button>}
        </div>
        <div className="assuranceEditorSearch">
          <label className="reqSearch"><span className="assuranceScreenReader">Find an element</span><input type="search" value={query} placeholder="Find an element…" onChange={event => setQuery(event.target.value)} /></label>
          {query.trim() && (matching.length === 0 ? <small role="status">No matching elements</small> :
            <Picker label="Jump to matching element" value={matching.some(row => row.id === node?.id) ? node?.id ?? "" : ""}
              options={matching.map(row => row.id)} display={id => nodeName(matching.find(row => row.id === id)!, draft.nodes)}
              onChange={id => { setFolded(new Set()); chooseNode(id); }} />)}
        </div>
        {outline ? <DiagramOutline draft={draft} selected={node?.id ?? ""} select={chooseNode} folded={folded} toggle={toggleBranch} matches={matches} assessment={activeView} /> :
          <Diagram graph={{ nodes: draft.nodes.map(row => row.code ? row : { ...row, code: codeOf(row, draft.nodes) }), edges: draft.edges }} assessment={activeView} zoom={zoom}
            selected={node?.id} query={query} folded={folded} onSelect={chooseNode} onMove={disabled ? undefined : move} />}
      </div>
      <aside className="assuranceInspector" aria-label="Diagram element details">
        {canTest(role) && <div className="assuranceInlineInput">
          <label>Element type<select value={nodeKind} disabled={disabled} onChange={event => setNodeKind(event.target.value as AssuranceNodeKind)}>
            {kinds.map(kind => <option key={kind}>{kind}</option>)}
          </select></label>
          <button type="button" disabled={disabled} onClick={addElement}><Plus />Add element</button>
        </div>}
        {node && <>
          <h2>{codeOf(node, draft.nodes)} · {node.kind}</h2>
          <div className="assuranceEditToolbar">
            {node.id === draft.rootId && <small>Main goal</small>}
            {node.kind === "Goal" && node.id !== draft.rootId && editable && <button type="button" disabled={disabled || draft.edges.some(edge => edge.to === node.id)} onClick={() => update(current => ({ ...current, rootId: node.id }))}>Set as main goal</button>}
            {draft.edges.some(edge => edge.from === node.id) && <button type="button" aria-expanded={!folded.has(node.id)} onClick={() => toggleBranch(node.id)}>{folded.has(node.id) ? "Expand branch" : "Collapse branch"}</button>}
          </div>
          {nodeStatus && !dirty && <p className="assuranceNodeStatus" role="status" data-status={nodeStatus.status}>{nodeStatus.status}{nodeStatus.approved ? " · Approved" : ""}{nodeStatus.reason ? " · " + nodeStatus.reason : ""}</p>}
          <label>Element title<input type="text" maxLength={256} value={node.title} disabled={disabled} placeholder="State one bounded claim or idea"
            onChange={event => updateNode(node.id, { title: event.target.value }, node.id + ":title")} onBlur={() => { pendingField.current = undefined; }} /></label>
          <label>{node.kind === "Strategy" ? "Rationale" : "Description"}<textarea rows={3} maxLength={4096} value={node.description} disabled={disabled}
            onChange={event => updateNode(node.id, { description: event.target.value }, node.id + ":description")} onBlur={() => { pendingField.current = undefined; }} /></label>
          {(node.kind === "Goal" || node.kind === "Strategy" || node.kind === "Solution") && <label className="check">
            <input type="checkbox" checked={!!node.undeveloped} disabled={disabled} onChange={event => updateNode(node.id, { undeveloped: event.target.checked })} /> Mark as undeveloped
          </label>}
          {!dirty && !!nodeStatus?.warnings?.length && <ul className="assuranceWarnings">{nodeStatus.warnings.map(warning => <li key={warning}>{warning}</li>)}</ul>}
          {editable && <details className="assuranceCoordinates">
            <summary>Position</summary>
            <div className="assuranceEditFields">
              {(["x", "y"] as const).map(axis => <label key={axis}>{axis === "x" ? "Horizontal" : "Vertical"}
                <input type="number" min={0} max={MAX_COORDINATE} step={1} disabled={disabled} value={node[axis] ?? positions.points.get(node.id)?.[axis] ?? 0}
                  onChange={event => {
                    const value = event.target.valueAsNumber;
                    if (!Number.isFinite(value)) return;
                    updateNode(node.id, { [axis]: Math.min(MAX_COORDINATE, Math.max(0, Math.round(value))) }, node.id + ":" + axis);
                  }} onBlur={() => { pendingField.current = undefined; }} />
              </label>)}
            </div>
          </details>}
          {(references.length > 0 || !!node.refs?.length) && <div className="assuranceInspectorSection">
            <h3>Source references</h3>
            {!!node.refs?.length && <ul>{node.refs.map(ref => {
              const key = referenceKey(ref);
              const source = sourcesByKey.get(key);
              return <li key={key}>
                <span>{source?.label ?? ref.kind + " · " + ref.id}</span>
                <span className="assuranceLinkActions">
                  {source?.page && <button type="button" onClick={() => go(source.page!)}>Open source</button>}
                  {editable && <button type="button" aria-label={"Remove reference " + (source?.label ?? ref.id)} disabled={disabled}
                    onClick={() => updateNode(node.id, { refs: node.refs?.filter(row => referenceKey(row) !== key) })}>Remove</button>}
                </span>
              </li>;
            })}</ul>}
            {editable && <div className="assuranceInlineInput">
              <Picker label="Source record" value={refKey} options={references.filter(source => !referenceKeys.has(source.key)).map(source => source.key)}
                display={key => sourcesByKey.get(key)?.label ?? key} searchable disabled={disabled} onChange={setRefKey} placeholder="Choose a source…" />
              <button type="button" disabled={disabled || !refKey || !sourcesByKey.has(refKey) || referenceKeys.has(refKey)} onClick={() => {
                const source = sourcesByKey.get(refKey);
                if (!source) return;
                updateNode(node.id, { refs: [...node.refs ?? [], source.ref] });
                setRefKey("");
              }}>Link source</button>
            </div>}
            {editable && !!node.refs?.length && nodeStatus?.status === "Stale" && !dirty && <button type="button" disabled={disabled}
              onClick={() => void act("assurance", { action: "refresh", caseId: item.id, nodeId: node.id })}>Rebind changed source records</button>}
          </div>}
          <div className="assuranceInspectorSection">
            <h3>Relationships</h3>
            <ul>{draft.edges.filter(edge => edge.from === node.id || edge.to === node.id).map(edge => {
              const relative = draft.nodes.find(row => row.id === (edge.from === node.id ? edge.to : edge.from));
              return <li key={edge.from + ":" + edge.to}>
                <span>{edge.from === node.id ? "To" : "From"} · {edge.kind} · {relative ? nodeName(relative, draft.nodes) : "Missing element"}</span>
                {editable && <button type="button" aria-label={"Remove link to " + (relative ? codeOf(relative, draft.nodes) : "missing element")} disabled={disabled}
                  onClick={() => update(current => ({ ...current, edges: current.edges.filter(row => row !== edge) }))}>Remove</button>}
              </li>;
            })}</ul>
            {editable && (node.kind === "Goal" || node.kind === "Strategy") && <>
              <label>Relationship type<select value={linkKind} disabled={disabled} onChange={event => { setLinkKind(event.target.value as AssuranceEdge["kind"]); setLinkTarget(""); }}>
                <option>SupportedBy</option><option>InContextOf</option>
              </select></label>
              <div className="assuranceInlineInput">
                <Picker label="Relationship target" value={validTargets.some(row => row.id === linkTarget) ? linkTarget : ""}
                  options={validTargets.map(row => row.id)} display={id => nodeName(validTargets.find(row => row.id === id)!, draft.nodes)} searchable
                  placeholder={validTargets.length ? "Choose target…" : "No valid targets"} disabled={disabled || !validTargets.length} onChange={setLinkTarget} />
                <button type="button" disabled={disabled || !linkedTarget || !validTargets.includes(linkedTarget)} onClick={() => {
                  if (!linkedTarget || !validTargets.includes(linkedTarget)) return;
                  update(current => ({ ...current, edges: [...current.edges, { from: node.id, to: linkedTarget.id, kind: linkKind }] }));
                  setLinkTarget("");
                }}>Connect</button>
              </div>
            </>}
          </div>
          {editable && node.id !== draft.rootId && <button className="assuranceRemove" type="button" disabled={disabled} onClick={() => {
            update(current => ({ ...current, nodes: current.nodes.filter(row => row.id !== node.id), edges: current.edges.filter(edge => edge.from !== node.id && edge.to !== node.id) }));
            chooseNode(draft.rootId);
          }}>Remove element</button>}
        </>}
      </aside>
    </div>
  </section>;
}
