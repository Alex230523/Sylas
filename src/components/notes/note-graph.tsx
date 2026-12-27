"use client";

import Link from "@/components/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  filterGraph,
  hitTest,
  initialPositions,
  neighbors,
  nodeRadius,
  tick,
  type GraphNode,
  type NoteGraph,
  type Point,
} from "@/domains/notes/graph-format";

/**
 * Graphe des notes (ADR 0041), à la manière d'Obsidian : chaque note est une
 * boule, chaque [[lien]] un trait ; une note très reliée est plus grosse. On
 * glisse une boule, on déplace la vue, on zoome à la molette ou à deux doigts ;
 * survoler une boule éclaire ses voisines, un clic l'ouvre. La même chose
 * existe en liste, lisible au clavier et au lecteur d'écran.
 */
type Props = {
  graph: NoteGraph;
  /** Graphe local d'une note : sa boule est mise en avant, sans options. */
  centerId?: string;
  compact?: boolean;
  /** Libellés des types d'éléments (« Tâche », « Livre »…), calculés côté serveur. */
  kindLabels: Record<string, string>;
};

const hrefOf = (n: Pick<GraphNode, "id" | "kind">) => (n.kind === "note" ? `/notes/${n.id}` : `/elements/${n.id}`);

type Palette = { note: string; item: string; edge: string; edgeHot: string; text: string; halo: string; bg: string };

/** Les couleurs viennent des jetons du thème (clair ou sombre), relus au besoin. */
function readPalette(el: HTMLElement): Palette {
  const css = getComputedStyle(el);
  const v = (name: string, fallback: string) => css.getPropertyValue(name).trim() || fallback;
  return {
    note: v("--accent", "#1d4ed8"),
    item: v("--muted", "#5b6472"),
    edge: v("--border-strong", "#d0d5dd"),
    edgeHot: v("--accent-line", "#c7d2fe"),
    text: v("--text", "#111827"),
    halo: v("--accent-soft", "#eef2ff"),
    bg: v("--panel", "#ffffff"),
  };
}

export function NoteGraphView({ graph, centerId, compact = false, kindLabels }: Props) {
  const [items, setItems] = useState(true);
  const [orphans, setOrphans] = useState(!centerId);
  const [query, setQuery] = useState("");
  const [mode, setMode] = useState<"graph" | "list">("graph");
  const shown = useMemo(() => filterGraph(graph, { items, orphans: orphans || Boolean(centerId) }), [graph, items, orphans, centerId]);
  const notes = shown.nodes.filter((n) => n.kind === "note").length;

  return (
    <div className="stack note-graph" style={{ gap: 10 }}>
      {!compact && (
        <div className="cluster note-graph-options" style={{ gap: 12 }}>
          <label className="field" style={{ minWidth: 200 }}>
            <span>Chercher une note</span>
            <input className="input" type="search" value={query} onChange={(e) => setQuery(e.target.value)} maxLength={100} />
          </label>
          <label className="cluster" style={{ gap: 6 }}>
            <input type="checkbox" checked={items} onChange={(e) => setItems(e.target.checked)} />
            <span>Tâches, contacts, livres… mentionnés</span>
          </label>
          <label className="cluster" style={{ gap: 6 }}>
            <input type="checkbox" checked={orphans} onChange={(e) => setOrphans(e.target.checked)} />
            <span>Notes sans lien</span>
          </label>
          <span className="cluster" role="group" aria-label="Affichage" style={{ gap: 4 }}>
            <button type="button" className="btn small" aria-pressed={mode === "graph"} onClick={() => setMode("graph")}>
              Graphe
            </button>
            <button type="button" className="btn small" aria-pressed={mode === "list"} onClick={() => setMode("list")}>
              Liste
            </button>
          </span>
        </div>
      )}
      <p className="tiny muted" aria-live="polite">
        {notes} note{notes > 1 ? "s" : ""}, {shown.nodes.length - notes} autre{shown.nodes.length - notes > 1 ? "s" : ""} élément
        {shown.nodes.length - notes > 1 ? "s" : ""}, {shown.edges.length} lien{shown.edges.length > 1 ? "s" : ""}
        {graph.truncated ? " · les 2 000 notes les plus récentes" : ""}
      </p>
      {shown.nodes.length === 0 ? (
        <p className="tiny muted">Rien à relier pour l&apos;instant : dans une note, « [[ » relie une autre note, une tâche, un contact…</p>
      ) : mode === "graph" ? (
        <GraphCanvas graph={shown} centerId={centerId} query={query} compact={compact} kindLabels={kindLabels} />
      ) : (
        <GraphList graph={shown} kindLabels={kindLabels} />
      )}
    </div>
  );
}

function GraphCanvas({
  graph,
  centerId,
  query,
  compact,
  kindLabels,
}: {
  graph: NoteGraph;
  centerId?: string;
  query: string;
  compact: boolean;
  kindLabels: Record<string, string>;
}) {
  const router = useRouter();
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [hoverId, setHoverId] = useState<string | null>(null);
  const hover = useMemo(() => (hoverId ? (graph.nodes.find((n) => n.id === hoverId) ?? null) : null), [hoverId, graph]);
  const graphRef = useRef(graph);
  useEffect(() => {
    graphRef.current = graph;
  }, [graph]);
  // L'état de la simulation vit hors de React : il change à chaque image.
  const state = useRef({
    ids: [] as string[],
    points: [] as Point[],
    radii: [] as number[],
    links: [] as { a: number; b: number }[],
    near: new Map<string, Set<string>>(),
    view: { x: 0, y: 0, k: 1 },
    alpha: 1,
    hover: null as number | null,
    query: "",
    frame: 0,
    /** Alex a zoomé ou déplacé la vue : on ne la recadre plus tout seul. */
    moved: false,
    fit: () => {},
    draw: () => {},
    wake: () => {},
  });

  useEffect(() => {
    state.current.query = query.trim().toLowerCase();
    state.current.draw();
  }, [query]);

  useEffect(() => {
    const canvas = canvasRef.current!;
    const wrap = wrapRef.current!;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const s = state.current;
    const index = new Map(graph.nodes.map((n, i) => [n.id, i]));
    // On garde la place des boules déjà posées quand les options changent.
    const previous = new Map(s.points.map((p, i) => [s.ids[i], p]));
    const start = initialPositions(graph.nodes.length);
    s.points = graph.nodes.map((n, i) => {
      const p = previous.get(n.id);
      return p ? { ...p, fixed: false } : start[i]!;
    });
    s.ids = graph.nodes.map((n) => n.id);
    s.hover = null;
    s.radii = graph.nodes.map((n) => nodeRadius(n) * (n.id === centerId ? 1.4 : 1));
    s.links = graph.edges.map((e) => ({ a: index.get(e.from)!, b: index.get(e.to)! }));
    s.near = neighbors(graph.edges);
    s.alpha = 1;
    let palette = readPalette(wrap);
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    const resize = () => {
      const ratio = window.devicePixelRatio || 1;
      canvas.width = Math.max(1, Math.round(wrap.clientWidth * ratio));
      canvas.height = Math.max(1, Math.round(wrap.clientHeight * ratio));
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      s.draw();
    };

    s.draw = () => {
      const w = wrap.clientWidth;
      const h = wrap.clientHeight;
      ctx.clearRect(0, 0, w, h);
      ctx.save();
      ctx.translate(w / 2 + s.view.x, h / 2 + s.view.y);
      ctx.scale(s.view.k, s.view.k);
      const hot = s.hover !== null ? graph.nodes[s.hover]!.id : (centerId ?? null);
      const around = hot ? (s.near.get(hot) ?? new Set<string>()) : null;
      const match = (n: GraphNode) => !s.query || n.title.toLowerCase().includes(s.query);
      // Les traits d'abord, sous les boules.
      ctx.lineWidth = 1 / s.view.k;
      for (const { a, b } of s.links) {
        const na = graph.nodes[a]!;
        const nb = graph.nodes[b]!;
        const lit = hot !== null && (na.id === hot || nb.id === hot);
        ctx.strokeStyle = lit ? palette.note : palette.edge;
        ctx.globalAlpha = hot && !lit ? 0.35 : s.query && !(match(na) || match(nb)) ? 0.25 : 1;
        ctx.lineWidth = (lit ? 2 : 1) / s.view.k;
        ctx.beginPath();
        ctx.moveTo(s.points[a]!.x, s.points[a]!.y);
        ctx.lineTo(s.points[b]!.x, s.points[b]!.y);
        ctx.stroke();
      }
      for (const [i, n] of graph.nodes.entries()) {
        const p = s.points[i]!;
        const dim = (hot !== null && n.id !== hot && !around!.has(n.id)) || (s.query !== "" && !match(n));
        ctx.globalAlpha = dim ? 0.25 : 1;
        // Un anneau de la couleur du fond détache les boules qui se touchent.
        ctx.beginPath();
        ctx.arc(p.x, p.y, s.radii[i]! + 1.5 / s.view.k, 0, Math.PI * 2);
        ctx.fillStyle = palette.bg;
        ctx.fill();
        ctx.beginPath();
        ctx.arc(p.x, p.y, s.radii[i]!, 0, Math.PI * 2);
        ctx.fillStyle = n.kind === "note" ? palette.note : palette.item;
        ctx.fill();
        if (n.pinned || n.id === centerId) {
          ctx.lineWidth = 2 / s.view.k;
          ctx.strokeStyle = palette.text;
          ctx.stroke();
        }
      }
      // Les noms : ceux qu'on regarde, et tous quand on a zoomé.
      ctx.globalAlpha = 1;
      ctx.font = `${12 / s.view.k}px Inter, system-ui, sans-serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "top";
      for (const [i, n] of graph.nodes.entries()) {
        const show =
          n.id === hot ||
          around?.has(n.id) ||
          (s.query !== "" && match(n)) ||
          // Sinon, les plus reliées d'abord ; toutes seulement quand il y en a peu et qu'on a zoomé.
          (s.view.k >= 0.8 && n.degree >= 4) ||
          (s.view.k >= 2.2 && graph.nodes.length <= 60) ||
          (compact && graph.nodes.length <= 8);
        if (!show) continue;
        const p = s.points[i]!;
        const max = n.id === hot ? 60 : 28;
        const label = n.title.length > max ? `${n.title.slice(0, max - 1)}…` : n.title;
        const y = p.y + s.radii[i]! + 3 / s.view.k;
        ctx.lineWidth = 3 / s.view.k;
        ctx.strokeStyle = palette.bg;
        ctx.strokeText(label, p.x, y);
        ctx.fillStyle = palette.text;
        ctx.fillText(label, p.x, y);
      }
      ctx.restore();
    };

    // Cadre la vue sur les boules (avec une marge pour les noms) : le graphe remplit sa toile.
    s.fit = () => {
      if (!s.points.length) return;
      const xs = s.points.map((p) => p.x);
      const ys = s.points.map((p) => p.y);
      const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
      const w = wrap.clientWidth;
      const h = wrap.clientHeight;
      const k = Math.min(2.5, Math.max(0.2, Math.min((w - 120) / Math.max(1, x1 - x0), (h - 100) / Math.max(1, y1 - y0))));
      s.view = { k, x: -((x0 + x1) / 2) * k, y: -((y0 + y1) / 2) * k };
    };
    const loop = () => {
      s.frame = 0;
      tick(s.points, s.links, s.alpha);
      s.alpha *= 0.985;
      if (!s.moved) s.fit();
      s.draw();
      if (s.alpha > 0.02) s.frame = requestAnimationFrame(loop);
    };
    s.wake = () => {
      s.alpha = Math.max(s.alpha, 0.3);
      if (!s.frame) s.frame = requestAnimationFrame(loop);
    };
    if (reduced) {
      // Sans animation : on pose tout d'un coup, puis on dessine.
      for (let i = 0; i < 300 && s.alpha > 0.02; i++, s.alpha *= 0.985) tick(s.points, s.links, s.alpha);
      s.alpha = 0;
      s.fit();
    }
    resize();
    if (!reduced) s.frame = requestAnimationFrame(loop);

    const observer = new ResizeObserver(resize);
    observer.observe(wrap);
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const retheme = () => {
      palette = readPalette(wrap);
      s.draw();
    };
    media.addEventListener("change", retheme);
    return () => {
      cancelAnimationFrame(s.frame);
      s.frame = 0;
      observer.disconnect();
      media.removeEventListener("change", retheme);
    };
  }, [graph, centerId, compact]);

  useEffect(() => {
    const canvas = canvasRef.current!;
    const wrap = wrapRef.current!;
    const s = state.current;
    const pointers = new Map<number, { x: number; y: number }>();
    let drag: { node: number | null; moved: boolean; startX: number; startY: number } | null = null;
    let pinch: { d: number; k: number } | null = null;
    const toGraph = (clientX: number, clientY: number) => {
      const r = canvas.getBoundingClientRect();
      return {
        x: (clientX - r.left - r.width / 2 - s.view.x) / s.view.k,
        y: (clientY - r.top - r.height / 2 - s.view.y) / s.view.k,
      };
    };
    const setHover = (i: number | null) => {
      if (s.hover === i) return;
      s.hover = i;
      canvas.style.cursor = i === null ? "grab" : "pointer";
      setHoverId(i === null ? null : (s.ids[i] ?? null));
      s.draw();
    };
    const down = (e: PointerEvent) => {
      canvas.setPointerCapture(e.pointerId);
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pointers.size === 2) {
        const [a, b] = [...pointers.values()];
        pinch = { d: Math.hypot(a!.x - b!.x, a!.y - b!.y), k: s.view.k };
        drag = null;
        return;
      }
      const g = toGraph(e.clientX, e.clientY);
      const node = hitTest(s.points, s.radii, g.x, g.y, 6 / s.view.k);
      drag = { node, moved: false, startX: e.clientX, startY: e.clientY };
      if (node !== null) s.points[node]!.fixed = true;
    };
    const move = (e: PointerEvent) => {
      if (pointers.has(e.pointerId)) pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pinch && pointers.size === 2) {
        const [a, b] = [...pointers.values()];
        s.view.k = Math.min(4, Math.max(0.2, pinch.k * (Math.hypot(a!.x - b!.x, a!.y - b!.y) / pinch.d)));
        s.moved = true;
        s.draw();
        return;
      }
      if (!drag) {
        const g = toGraph(e.clientX, e.clientY);
        setHover(hitTest(s.points, s.radii, g.x, g.y, 4 / s.view.k));
        return;
      }
      if (Math.hypot(e.clientX - drag.startX, e.clientY - drag.startY) > 4) drag.moved = true;
      if (drag.node !== null) {
        const g = toGraph(e.clientX, e.clientY);
        s.points[drag.node]!.x = g.x;
        s.points[drag.node]!.y = g.y;
        s.wake();
      } else if (drag.moved) {
        s.view.x += e.movementX;
        s.view.y += e.movementY;
        s.moved = true;
        s.draw();
      }
    };
    const up = (e: PointerEvent) => {
      pointers.delete(e.pointerId);
      if (pointers.size < 2) pinch = null;
      if (!drag) return;
      if (drag.node !== null) {
        s.points[drag.node]!.fixed = false;
        if (!drag.moved) {
          const id = s.ids[drag.node];
          const node = graphRef.current.nodes.find((n) => n.id === id);
          if (node) router.push(hrefOf(node));
        }
      }
      drag = null;
    };
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      const r = canvas.getBoundingClientRect();
      const mx = e.clientX - r.left - r.width / 2;
      const my = e.clientY - r.top - r.height / 2;
      const k = Math.min(4, Math.max(0.2, s.view.k * Math.exp(-e.deltaY * 0.0015)));
      // Le point sous la souris reste sous la souris.
      s.view.x = mx - ((mx - s.view.x) * k) / s.view.k;
      s.view.y = my - ((my - s.view.y) * k) / s.view.k;
      s.view.k = k;
      s.moved = true;
      s.draw();
    };
    const leave = () => setHover(null);
    canvas.addEventListener("pointerdown", down);
    canvas.addEventListener("pointermove", move);
    canvas.addEventListener("pointerup", up);
    canvas.addEventListener("pointercancel", up);
    canvas.addEventListener("pointerleave", leave);
    wrap.addEventListener("wheel", wheel, { passive: false });
    return () => {
      canvas.removeEventListener("pointerdown", down);
      canvas.removeEventListener("pointermove", move);
      canvas.removeEventListener("pointerup", up);
      canvas.removeEventListener("pointercancel", up);
      canvas.removeEventListener("pointerleave", leave);
      wrap.removeEventListener("wheel", wheel);
    };
  }, [router]);

  const zoom = (factor: number) => {
    const s = state.current;
    s.view.k = Math.min(4, Math.max(0.2, s.view.k * factor));
    s.moved = true;
    s.draw();
  };
  const recenter = () => {
    const s = state.current;
    s.moved = false;
    s.fit();
    s.draw();
  };

  return (
    <div className="note-graph-stage-wrap">
      <div
        ref={wrapRef}
        className={`note-graph-stage${compact ? " compact" : ""}`}
        role="img"
        aria-label={`Graphe de ${graph.nodes.length} notes et éléments reliés par ${graph.edges.length} liens ; la liste donne la même chose au clavier`}
      >
        <canvas ref={canvasRef} />
      </div>
      <div className="plan-tools note-graph-tools" role="group" aria-label="Vue">
        <button type="button" className="btn small" onClick={() => zoom(1.25)}>
          +<span className="sr"> Zoomer</span>
        </button>
        <button type="button" className="btn small" onClick={() => zoom(0.8)}>
          −<span className="sr"> Dézoomer</span>
        </button>
        <button type="button" className="btn small" onClick={recenter}>
          Recentrer
        </button>
      </div>
      {hover && (
        <p className="note-graph-hover tiny" aria-hidden="true">
          <b>{hover.title}</b> · {hover.kind === "note" ? (hover.category ?? "Note") : (kindLabels[hover.kind] ?? hover.kind)} ·{" "}
          {hover.degree} lien
          {hover.degree > 1 ? "s" : ""}
        </p>
      )}
    </div>
  );
}

/** La même chose en liste : chaque note, ce qu'elle relie. */
function GraphList({ graph, kindLabels }: { graph: NoteGraph; kindLabels: Record<string, string> }) {
  const near = neighbors(graph.edges);
  const byId = new Map(graph.nodes.map((n) => [n.id, n]));
  const notes = graph.nodes.filter((n) => n.kind === "note").sort((a, b) => b.degree - a.degree || a.title.localeCompare(b.title, "fr"));
  return (
    <ul className="list inline-links note-graph-list" style={{ gap: 8 }}>
      {notes.map((n) => (
        <li key={n.id}>
          <Link href={hrefOf(n)}>{n.title}</Link>
          <span className="tiny muted">
            {" "}
            · {n.degree} lien{n.degree > 1 ? "s" : ""}
          </span>
          {(near.get(n.id)?.size ?? 0) > 0 && (
            <ul className="tiny note-graph-links">
              {[...near.get(n.id)!].map((id) => {
                const other = byId.get(id)!;
                return (
                  <li key={id}>
                    <Link href={hrefOf(other)}>{other.title}</Link>
                    {other.kind !== "note" && <span className="muted"> ({kindLabels[other.kind] ?? other.kind})</span>}
                  </li>
                );
              })}
            </ul>
          )}
        </li>
      ))}
    </ul>
  );
}
