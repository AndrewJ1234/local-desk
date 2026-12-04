import { useEffect, useMemo, useRef, useState } from "react";
import type { IDockviewPanelProps } from "dockview-react";
import {
  forceCenter,
  forceCollide,
  forceLink,
  forceManyBody,
  forceSimulation,
  type Simulation,
  type SimulationLinkDatum,
  type SimulationNodeDatum,
} from "d3-force";
import * as api from "../lib/api";
import { aroundNode, radius } from "./graph";
import { openPane, workspaceOf } from "../shell/panes";
import { on } from "../lib/events";

type Node = api.GraphNode & SimulationNodeDatum;
type Link = SimulationLinkDatum<Node> & { kind: api.GraphEdge["kind"] };

/** Canvas colours read from the theme tokens in styles.css (canvas cannot use CSS variables). */
function colors(el: Element) {
  const css = getComputedStyle(el);
  const v = (name: string) => css.getPropertyValue(name).trim();
  return {
    fill: { note: "#8e8e93", capture: "#636366", tag: v("--tag") },
    accent: v("--accent"),
    tint: v("--tint"),
    text: v("--text"),
    muted: v("--muted"),
  };
}
const reducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Opens a dot in the map's workspace: a note or capture in the editor, a tag as its timeline. */
function openNode(panelId: string, n: api.GraphNode): void {
  const ws = workspaceOf(panelId) ?? "notes";
  if (n.kind === "tag") openPane(ws, { kind: "timeline", subject: n.label });
  else if (n.path) openPane(ws, { kind: "editor", path: n.path, line: n.line ?? undefined });
}

export function GraphPane(props: IDockviewPanelProps<{ kind: "graph"; focus?: string }>) {
  const focusPath = props.params.focus; // the note's full path
  const [mode, setMode] = useState<"all" | "around">(focusPath ? "around" : "all");
  const [graph, setGraph] = useState<api.Graph | null>(null);
  const [failed, setFailed] = useState(false);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const positions = useRef(new Map<string, { x: number; y: number }>());

  useEffect(() => {
    let live = true;
    const load = () =>
      api
        .thoughtGraph()
        .then((g) => live && (setGraph(g), setFailed(false)))
        .catch(() => live && setFailed(true));
    void load();
    const off = api.onIndexChanged(() => void load());
    return () => {
      live = false;
      void off.then((f) => f());
    };
  }, []);

  const map = useMemo(() => {
    if (!graph) return null;
    const focus = graph.nodes.find((n) => n.kind === "note" && n.path === focusPath)?.id;
    return { focus, shown: mode === "around" && focus ? aroundNode(graph, focus, 2) : graph };
  }, [graph, mode, focusPath]);
  const shown = map?.shown;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !map) return;
    const { focus, shown } = map;
    const nodes: Node[] = shown.nodes.map((n) => ({ ...n, ...positions.current.get(n.id) }));
    const links: Link[] = shown.edges.map((e) => ({ source: e.source, target: e.target, kind: e.kind }));
    const view = { x: 0, y: 0, k: 1 };
    let hovered: Node | null = null;
    const ctx = canvas.getContext("2d")!;

    let c = colors(canvas);
    const draw = () => {
      const dpr = window.devicePixelRatio || 1;
      const { width, height } = canvas;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, width, height);
      ctx.setTransform(dpr * view.k, 0, 0, dpr * view.k, width / 2 + dpr * view.x, height / 2 + dpr * view.y);
      ctx.lineWidth = 1 / view.k;
      for (const l of links) {
        const s = l.source as Node;
        const t = l.target as Node;
        ctx.strokeStyle = l.kind === "similar" ? `rgba(${c.tint}, .08)` : `rgba(${c.tint}, .18)`;
        ctx.setLineDash(l.kind === "similar" ? [3 / view.k, 3 / view.k] : []);
        ctx.beginPath();
        ctx.moveTo(s.x!, s.y!);
        ctx.lineTo(t.x!, t.y!);
        ctx.stroke();
      }
      ctx.setLineDash([]);
      for (const n of nodes) {
        ctx.fillStyle = n.id === focus ? c.accent : c.fill[n.kind];
        ctx.beginPath();
        ctx.arc(n.x!, n.y!, radius(n.degree), 0, 2 * Math.PI);
        ctx.fill();
      }
      ctx.font = `${11 / view.k}px -apple-system, sans-serif`;
      ctx.textAlign = "center";
      for (const n of nodes) {
        const label = n === hovered || n.id === focus || n.kind === "tag" || (view.k > 1.6 && n.degree > 2);
        if (!label) continue;
        ctx.fillStyle = n === hovered ? c.text : c.muted;
        ctx.fillText(n.label, n.x!, n.y! + radius(n.degree) + 12 / view.k);
      }
    };

    const sim: Simulation<Node, Link> = forceSimulation(nodes)
      .force("link", forceLink<Node, Link>(links).id((d) => d.id).distance(40))
      .force("charge", forceManyBody().strength(-40))
      .force("center", forceCenter(0, 0))
      .force("collide", forceCollide<Node>((d) => radius(d.degree) + 2))
      .alphaMin(0.01);
    if (reducedMotion()) {
      sim.stop();
      sim.tick(300);
    } else {
      sim.on("tick", draw);
    }

    const resize = () => {
      const dpr = window.devicePixelRatio || 1;
      canvas.width = canvas.clientWidth * dpr;
      canvas.height = canvas.clientHeight * dpr;
      draw();
    };
    const ro = new ResizeObserver(resize);
    ro.observe(canvas);

    // Pointer position → graph coordinates.
    const toGraph = (e: PointerEvent | WheelEvent) => {
      const r = canvas.getBoundingClientRect();
      return {
        x: (e.clientX - r.left - r.width / 2 - view.x) / view.k,
        y: (e.clientY - r.top - r.height / 2 - view.y) / view.k,
      };
    };
    const nodeAt = (p: { x: number; y: number }) =>
      nodes.find((n) => Math.hypot(n.x! - p.x, n.y! - p.y) <= radius(n.degree) + 3 / view.k) ?? null;

    let drag: { node: Node | null; startX: number; startY: number; moved: boolean; vx: number; vy: number } | null = null;
    const onDown = (e: PointerEvent) => {
      canvas.setPointerCapture(e.pointerId);
      drag = { node: nodeAt(toGraph(e)), startX: e.clientX, startY: e.clientY, moved: false, vx: view.x, vy: view.y };
    };
    const onMove = (e: PointerEvent) => {
      if (!drag) {
        const h = nodeAt(toGraph(e));
        if (h !== hovered) {
          hovered = h;
          canvas.style.cursor = h ? "pointer" : "default";
          draw();
        }
        return;
      }
      const dx = e.clientX - drag.startX;
      const dy = e.clientY - drag.startY;
      if (Math.hypot(dx, dy) > 4) drag.moved = true;
      if (!drag.moved) return;
      if (drag.node) {
        const p = toGraph(e);
        drag.node.fx = p.x;
        drag.node.fy = p.y;
        drag.node.x = p.x;
        drag.node.y = p.y;
        if (!reducedMotion()) sim.alphaTarget(0.2).restart();
      } else {
        view.x = drag.vx + dx;
        view.y = drag.vy + dy;
      }
      draw();
    };
    const onUp = () => {
      if (drag?.node && !drag.moved) openNode(props.api.id, drag.node);
      if (drag?.node) {
        drag.node.fx = null;
        drag.node.fy = null;
        sim.alphaTarget(0);
      }
      drag = null;
    };
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const before = toGraph(e);
      view.k = Math.min(4, Math.max(0.2, view.k * Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.002))));
      const after = toGraph(e);
      view.x += (after.x - before.x) * view.k;
      view.y += (after.y - before.y) * view.k;
      draw();
    };
    canvas.addEventListener("pointerdown", onDown);
    canvas.addEventListener("pointermove", onMove);
    canvas.addEventListener("pointerup", onUp);
    canvas.addEventListener("pointercancel", onUp);
    canvas.addEventListener("wheel", onWheel, { passive: false });

    const offTheme = on("theme-changed", () => {
      c = colors(canvas);
      draw();
    });

    return () => {
      offTheme();
      sim.stop();
      for (const n of nodes) positions.current.set(n.id, { x: n.x!, y: n.y! });
      ro.disconnect();
      canvas.removeEventListener("pointerdown", onDown);
      canvas.removeEventListener("pointermove", onMove);
      canvas.removeEventListener("pointerup", onUp);
      canvas.removeEventListener("pointercancel", onUp);
      canvas.removeEventListener("wheel", onWheel);
    };
    // props.api.id is stable for the panel's life.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map]);

  return (
    <div className="graph-pane">
      <canvas ref={canvasRef} className="graph-canvas" />
      <div className="segmented graph-modes" role="group" aria-label="Map shows">
        <button aria-pressed={mode === "all"} onClick={() => setMode("all")}>
          Everything
        </button>
        <button aria-pressed={mode === "around"} disabled={!focusPath} onClick={() => setMode("around")}>
          Around this note
        </button>
      </div>
      {failed && <div className="graph-empty">The map is not available yet — the index is still being built.</div>}
      {graph && graph.nodes.length === 0 && <div className="graph-empty">Nothing to show yet. Write a note or a capture.</div>}
      {shown && shown.nodes.length > 0 && shown.edges.length === 0 && (
        <div className="graph-hint">No links yet. Link a note with [[its name]] or add a #tag, and the dots join up.</div>
      )}
    </div>
  );
}
