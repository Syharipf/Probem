import { createElement, useEffect, useId, useMemo, useRef, useState, type PointerEvent } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { AssuranceCase, AssuranceCaseStatus, AssuranceEdge, AssuranceNode } from "./model";

const NODE_WIDTH = 200;
const NODE_HEIGHT = 108;
const GAP_X = 42;
const GAP_Y = 60;
const MARGIN = 24;
type Point = { x: number; y: number };
type Graph = Pick<AssuranceCase, "nodes" | "edges">;
type Layout = { points: Map<string, Point>; width: number; height: number };

export function layoutDiagram(graph: Graph, useStored = true): Layout {
  const nodes = new Map(graph.nodes.map(node => [node.id, node]));
  const outbound = new Map<string, string[]>();
  const incoming = new Map(graph.nodes.map(node => [node.id, 0]));
  for (const edge of graph.edges) {
    if (!nodes.has(edge.from) || !nodes.has(edge.to)) continue;
    const targets = outbound.get(edge.from) ?? [];
    targets.push(edge.to);
    outbound.set(edge.from, targets);
    incoming.set(edge.to, (incoming.get(edge.to) ?? 0) + 1);
  }
  const queue = [...incoming].filter(([, count]) => count === 0).map(([id]) => id);
  const depth = new Map(queue.map(id => [id, 0]));
  for (let index = 0; index < queue.length; index++) {
    const parent = queue[index];
    for (const child of outbound.get(parent) ?? []) {
      depth.set(child, Math.max(depth.get(child) ?? 0, (depth.get(parent) ?? 0) + 1));
      const count = (incoming.get(child) ?? 0) - 1;
      incoming.set(child, count);
      if (count === 0) queue.push(child);
    }
  }
  const fallback = Math.max(0, ...depth.values()) + 1;
  const rows = new Map<number, string[]>();
  for (const node of graph.nodes) {
    const level = (incoming.get(node.id) === 0 ? depth.get(node.id) : undefined) ?? fallback;
    const row = rows.get(level) ?? [];
    row.push(node.id);
    rows.set(level, row);
  }
  const widest = Math.max(1, ...[...rows.values()].map(row => row.length));
  const points = new Map<string, Point>();
  let width = NODE_WIDTH + MARGIN * 2, height = NODE_HEIGHT + MARGIN * 2;
  for (const [level, row] of rows) {
    row.forEach((id, column) => {
      const node = nodes.get(id)!;
      const x = useStored && node.x !== undefined ? node.x : MARGIN + (column + (widest - row.length) / 2) * (NODE_WIDTH + GAP_X);
      const y = useStored && node.y !== undefined ? node.y : MARGIN + level * (NODE_HEIGHT + GAP_Y);
      points.set(id, { x, y });
      width = Math.max(width, x + NODE_WIDTH + MARGIN);
      height = Math.max(height, y + NODE_HEIGHT + MARGIN);
    });
  }
  return { points, width, height };
}

function visibleGraph(graph: Graph, folded?: ReadonlySet<string>): Graph {
  if (!folded?.size) return graph;
  const incoming = new Set(graph.edges.map(edge => edge.to));
  const reachable = new Set<string>();
  const queue = graph.nodes.filter(node => !incoming.has(node.id)).map(node => node.id);
  for (let index = 0; index < queue.length; index++) {
    const id = queue[index];
    if (reachable.has(id)) continue;
    reachable.add(id);
    if (folded.has(id)) continue;
    for (const edge of graph.edges) if (edge.from === id) queue.push(edge.to);
  }
  return { nodes: graph.nodes.filter(node => reachable.has(node.id)),
    edges: graph.edges.filter(edge => reachable.has(edge.from) && reachable.has(edge.to) && !folded.has(edge.from)) };
}

function textLines(text: string, limit: number, max: number) {
  const chars = Array.from(text.trim().replace(/\s+/g, " "));
  const rows: string[] = [];
  let offset = 0;
  while (rows.length < max && offset < chars.length) {
    const candidate = chars.slice(offset, offset + limit);
    if (offset + limit >= chars.length) {
      rows.push(candidate.join(""));
      break;
    }
    if (rows.length === max - 1) {
      rows.push(candidate.slice(0, -1).join("").trimEnd() + "…");
      break;
    }
    const space = candidate.lastIndexOf(" ");
    const end = space > limit / 2 ? space : candidate.length;
    rows.push(candidate.slice(0, end).join(""));
    offset += end;
    if (chars[offset] === " ") offset++;
  }
  return rows;
}

const small = (kind: AssuranceNode["kind"]) => kind === "Solution";
const center = (p: Point): Point => ({ x: p.x + NODE_WIDTH / 2, y: p.y + NODE_HEIGHT / 2 });

function linkPath(from: Point, to: Point, fromNode: AssuranceNode, toNode: AssuranceNode) {
  const a = center(from), b = center(to);
  const dx = b.x - a.x, dy = b.y - a.y;
  if (dx === 0 && dy === 0) return "";
  const anchor = (p: Point, kind: AssuranceNode["kind"], vx: number, vy: number) => {
    const halfWidth = small(kind) ? 49 : 100, halfHeight = small(kind) ? 49 : 46;
    const ratio = small(kind) ? 49 / Math.hypot(vx, vy) : 1 / Math.max(Math.abs(vx) / halfWidth, Math.abs(vy) / halfHeight);
    return { x: p.x + vx * ratio, y: p.y + vy * ratio };
  };
  const start = anchor(a, fromNode.kind, dx, dy);
  const finish = anchor(b, toNode.kind, -dx, -dy);
  return `M${start.x} ${start.y} L${finish.x} ${finish.y}`;
}

function outlineShape(kind: AssuranceNode["kind"], exported: boolean) {
  const props = exported ? { fill:"#ffffff", stroke:"#315064", strokeWidth:1.6 } : { className:"assuranceNodeShape" };
  if (kind === "Solution") return <circle cx="100" cy="54" r="49" {...props} />;
  if (kind === "Strategy") return <polygon points="20,8 200,8 180,100 0,100" {...props} />;
  if (kind === "Assumption" || kind === "Justification") return <ellipse cx="100" cy="54" rx="100" ry="46" {...props} />;
  return <rect y="8" width="200" height="92" rx={kind === "Context" ? 20 : 3} {...props} />;
}

function NodeArt({ node, status, exported = false }: { node: AssuranceNode; status?: string; exported?: boolean }) {
  const rows = textLines(node.title || node.kind, small(node.kind) ? 12 : 24, 3);
  const marker = node.kind === "Assumption" ? "A" : node.kind === "Justification" ? "J" : "";
  return <>
    {outlineShape(node.kind, exported)}
    {node.undeveloped && <polygon className={exported ? undefined : "assuranceUndeveloped"} points="100,99 107,106 100,113 93,106"
      fill={exported ? "#ffffff" : undefined} stroke={exported ? "#315064" : undefined} />}
    {marker && <text x="167" y="77" className={exported ? undefined : "assuranceNotationTag"} fill={exported ? "#315064" : undefined} fontSize="10">{marker}</text>}
    <text x="100" y={small(node.kind) ? 26 : 29} textAnchor="middle" fontSize="11" fontWeight="700"
      fill={exported ? "#315064" : undefined} className={exported ? undefined : "assuranceNodeCode"}>{node.code ?? node.kind}</text>
    <text x="100" y={small(node.kind) ? 44 : 46} textAnchor="middle" fontSize={small(node.kind) ? 10 : 12}
      fill={exported ? "#17212a" : undefined} className={exported ? undefined : "assuranceNodeTitle"}>
      {rows.map((line, index) => <tspan key={index} x="100" dy={index ? small(node.kind) ? 11 : 13 : 0}>{line}</tspan>)}
    </text>
    {(status || node.undeveloped) && <text x="100" y={small(node.kind) ? 83 : 90} textAnchor="middle" fontSize="10"
      fill={exported ? "#315064" : undefined} className={exported ? undefined : "assuranceNodeState"}>{status ?? "Undeveloped"}</text>}
  </>;
}

function Markers({ id, exported }: { id: string; exported?: boolean }) {
  return <defs>
    <marker id={id + "-support"} markerWidth="10" markerHeight="9" refX="9" refY="4.5" orient="auto" markerUnits="userSpaceOnUse">
      <polygon points="0,0 10,4.5 0,9" fill={exported ? "#315064" : undefined} className={exported ? undefined : "assuranceSolidArrow"} />
    </marker>
    <marker id={id + "-context"} markerWidth="10" markerHeight="9" refX="9" refY="4.5" orient="auto" markerUnits="userSpaceOnUse">
      <polyline points="0,0 9,4.5 0,9" fill="none" stroke={exported ? "#536777" : undefined} className={exported ? undefined : "assuranceOpenArrow"} />
    </marker>
  </defs>;
}

function Edges({ graph, points, id, exported = false }: { graph: Graph; points: Layout["points"]; id: string; exported?: boolean }) {
  const nodes = new Map(graph.nodes.map(node => [node.id, node]));
  return <g>{graph.edges.map((edge: AssuranceEdge) => {
    const source = nodes.get(edge.from), target = nodes.get(edge.to), from = points.get(edge.from), to = points.get(edge.to);
    if (!source || !target || !from || !to) return null;
    const isContext = edge.kind === "InContextOf";
    return <path key={`${edge.from}:${edge.to}`} d={linkPath(from, to, source, target)} fill="none" strokeWidth="1.5"
      strokeDasharray={isContext ? "5 4" : undefined} stroke={exported ? "#536777" : undefined}
      className={exported ? undefined : "assuranceDiagramEdge"} markerEnd={`url(#${id}-${isContext ? "context" : "support"})`} />;
  })}</g>;
}

export function renderDiagramSvg(graph: Graph, assessment?: AssuranceCaseStatus, title = "Assurance case"): string {
  const layout = layoutDiagram(graph);
  const height = layout.height + 50;
  return '<?xml version="1.0" encoding="UTF-8"?>\n' + renderToStaticMarkup(
    <svg xmlns="http://www.w3.org/2000/svg" width={layout.width} height={height} viewBox={`0 0 ${layout.width} ${height}`}>
      <title>{title}</title><desc>Goal Structuring Notation assurance argument</desc>
      <rect width={layout.width} height={height} fill="#ffffff" />
      <text x="24" y="30" fontSize="16" fontWeight="700" fill="#17212a" fontFamily="sans-serif">{textLines(title, Math.max(20, Math.floor((layout.width - 48) / 9)), 1)[0]}</text>
      <Markers id="argument" exported />
      <g transform="translate(0 42)" fontFamily="sans-serif">
        <Edges graph={graph} points={layout.points} id="argument" exported />
        {graph.nodes.map(node => {
          const point = layout.points.get(node.id)!;
          return <g key={node.id} transform={`translate(${point.x} ${point.y})`}><title>{node.title}</title><desc>{node.description}</desc>
            <NodeArt node={node} status={assessment?.nodes[node.id]?.status} exported />
          </g>;
        })}
      </g>
    </svg>,
  );
}

type Drag = { id: string; root: Point; pointer: Point; initial: Point };
type DiagramProps = {
  graph: Graph;
  assessment?: AssuranceCaseStatus;
  zoom: number;
  selected?: string;
  query?: string;
  folded?: ReadonlySet<string>;
  onSelect: (id: string) => void;
  onMove?: (id: string, x: number, y: number) => void;
};

export function Diagram({ graph, assessment, zoom, selected, query = "", folded, onSelect, onMove }: DiagramProps) {
  const id = "diagram" + useId().replace(/[^a-z0-9]/gi, "");
  const viewport = useRef<HTMLDivElement>(null);
  const svg = useRef<SVGSVGElement>(null);
  const drag = useRef<Drag | undefined>(undefined);
  const [preview, setPreview] = useState<{ id: string; point: Point }>();
  const [visibleArea, setVisibleArea] = useState({ left:0, top:0, width:0, height:0 });
  const visible = useMemo(() => visibleGraph(graph, folded), [graph, folded]);
  const layout = useMemo(() => layoutDiagram(visible), [visible]);
  const points = preview ? new Map(layout.points).set(preview.id, preview.point) : layout.points;
  const queryText = query.trim().toLocaleLowerCase();
  const width = layout.width * zoom, height = layout.height * zoom;

  useEffect(() => {
    const area = viewport.current;
    if (!area) return;
    const update = () => setVisibleArea({left:area.scrollLeft,top:area.scrollTop,width:area.clientWidth,height:area.clientHeight});
    update();
    const observer = new ResizeObserver(update);
    observer.observe(area);
    area.addEventListener("scroll", update, { passive:true });
    return () => { observer.disconnect(); area.removeEventListener("scroll", update); };
  }, [width, height]);

  useEffect(() => {
    const area = viewport.current;
    const point = selected ? layout.points.get(selected) : undefined;
    if (!area || !point) return;
    const { x, y } = point;
    if (x * zoom < area.scrollLeft || (x + NODE_WIDTH) * zoom > area.scrollLeft + area.clientWidth ||
      y * zoom < area.scrollTop || (y + NODE_HEIGHT) * zoom > area.scrollTop + area.clientHeight) {
      area.scrollTo({ left:(x + NODE_WIDTH / 2) * zoom - area.clientWidth / 2,
        top:(y + NODE_HEIGHT / 2) * zoom - area.clientHeight / 2 });
    }
  }, [selected, layout.points, zoom]);

  function position(element: SVGSVGElement | null, x: number, y: number) {
    const matrix = element?.getScreenCTM();
    if (!matrix) return undefined;
    const point = new DOMPoint(x, y).matrixTransform(matrix.inverse());
    return { x:point.x, y:point.y };
  }

  function draggedPoint(event: PointerEvent<SVGGElement>, active: Drag) {
    const pointer = position(svg.current, event.clientX, event.clientY);
    if (!pointer) return active.root;
    return { x:Math.max(0, Math.min(layout.width - NODE_WIDTH, active.root.x + pointer.x - active.pointer.x)),
      y:Math.max(0, Math.min(layout.height - NODE_HEIGHT, active.root.y + pointer.y - active.pointer.y)) };
  }

  return <div className="assuranceDiagramFrame">
    <div className="assuranceDiagramViewport" tabIndex={0} aria-label="Scrollable argument diagram" ref={viewport}>
      <svg ref={svg} width={width} height={height} viewBox={`0 0 ${layout.width} ${layout.height}`} aria-label="Goal Structuring Notation diagram">
        <title>Goal Structuring Notation diagram</title>
        <Markers id={id} />
        <Edges graph={visible} points={points} id={id} />
        {visible.nodes.map(node => {
          const point = points.get(node.id)!;
          const status = assessment?.nodes[node.id]?.status;
          const match = !!queryText && `${node.code ?? ""} ${node.title} ${node.kind}`.toLocaleLowerCase().includes(queryText);
          return <g key={node.id} role="button" tabIndex={0} aria-pressed={selected === node.id}
            aria-label={[node.code, node.kind, node.title, status].filter(Boolean).join(" · ")}
            className="assuranceDiagramNode" data-status={status} data-match={match || undefined} data-movable={!!onMove || undefined}
            transform={`translate(${point.x} ${point.y})`}
            onClick={() => onSelect(node.id)}
            onPointerDown={event => {
              if (!onMove || event.button !== 0) return;
              const pointer = position(svg.current, event.clientX, event.clientY);
              if (!pointer) return;
              onSelect(node.id);
              event.currentTarget.setPointerCapture(event.pointerId);
              drag.current = { id:node.id, root:point, pointer, initial:{ x:event.clientX, y:event.clientY } };
            }}
            onPointerMove={event => {
              if (drag.current?.id !== node.id) return;
              setPreview({ id:node.id, point:draggedPoint(event, drag.current) });
            }}
            onPointerUp={event => {
              const active = drag.current;
              if (!active || active.id !== node.id) return;
              drag.current = undefined;
              setPreview(undefined);
              if (Math.hypot(active.initial.x - event.clientX, active.initial.y - event.clientY) < 3) return;
              const moved = draggedPoint(event, active);
              onMove?.(node.id, moved.x, moved.y);
            }}
            onPointerCancel={() => { drag.current = undefined; setPreview(undefined); }}
            onKeyDown={event => {
              if (event.key === "Enter" || event.key === " ") { event.preventDefault(); onSelect(node.id); }
              if (!onMove || !event.key.startsWith("Arrow")) return;
              const step = event.shiftKey ? 24 : 8;
              const dx = event.key === "ArrowLeft" ? -step : event.key === "ArrowRight" ? step : 0;
              const dy = event.key === "ArrowUp" ? -step : event.key === "ArrowDown" ? step : 0;
              event.preventDefault();
              onSelect(node.id);
              onMove(node.id, point.x + dx, point.y + dy);
            }}>
            <title>{node.title || node.kind}</title>
            <NodeArt node={node} status={status} />
          </g>;
        })}
      </svg>
    </div>
    {(width > visibleArea.width + 8 || height > visibleArea.height + 8) && <svg className="assuranceMinimap"
      width="136" height="88" viewBox={`0 0 ${layout.width} ${layout.height}`} aria-label="Diagram overview map" role="img"
      onClick={event => {
        const p = position(event.currentTarget, event.clientX, event.clientY);
        const area = viewport.current;
        if (p && area) area.scrollTo({left:p.x * zoom - area.clientWidth / 2,top:p.y * zoom - area.clientHeight / 2});
      }}>
      <title>Diagram overview map</title>
      {visible.nodes.map(node => {
        const p = points.get(node.id)!;
        return createElement("rect", { key:node.id, x:p.x, y:p.y, width:NODE_WIDTH, height:NODE_HEIGHT,
          className:"assuranceMinimapNode", "data-selected":node.id === selected || undefined });
      })}
      <rect className="assuranceMinimapWindow" x={visibleArea.left / zoom} y={visibleArea.top / zoom}
        width={Math.min(layout.width, visibleArea.width / zoom)} height={Math.min(layout.height, visibleArea.height / zoom)} />
    </svg>}
  </div>;
}
