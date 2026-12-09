/**
 * Graphe des notes (ADR 0041) : les notes sont des boules, leurs liens
 * `mentions` des traits. Calculs purs : voisins, taille d'une boule, filtre, et
 * la mise en place par forces (les boules se repoussent, les traits les
 * rapprochent, un léger rappel vers le centre), sans bibliothèque.
 */

export type GraphNode = {
  id: string;
  /** « note », ou le type de l'élément mentionné (tâche, contact, livre…). */
  kind: string;
  title: string;
  category: string | null;
  pinned: boolean;
  /** Nombre de traits qui touchent la boule. */
  degree: number;
};
export type GraphEdge = { from: string; to: string };
export type NoteGraph = { nodes: GraphNode[]; edges: GraphEdge[]; truncated: boolean };

/** Rayon d'une boule, en pixels à l'échelle 1 : plus une note est reliée, plus elle est grosse. */
export function nodeRadius(node: Pick<GraphNode, "kind" | "degree">): number {
  const base = node.kind === "note" ? 5 : 3.5;
  return base + Math.min(14, Math.sqrt(node.degree) * 2.2);
}

/** Les voisins directs de chaque boule (dans les deux sens). */
export function neighbors(edges: readonly GraphEdge[]): Map<string, Set<string>> {
  const map = new Map<string, Set<string>>();
  for (const e of edges) {
    if (!map.has(e.from)) map.set(e.from, new Set());
    if (!map.has(e.to)) map.set(e.to, new Set());
    map.get(e.from)!.add(e.to);
    map.get(e.to)!.add(e.from);
  }
  return map;
}

/**
 * Ce qu'on montre : les notes seules ou avec les éléments qu'elles mentionnent,
 * avec ou sans les notes isolées (aucun lien). Les degrés sont recomptés.
 */
export function filterGraph(graph: NoteGraph, options: { items: boolean; orphans: boolean }): NoteGraph {
  const keep = new Set(graph.nodes.filter((n) => options.items || n.kind === "note").map((n) => n.id));
  const edges = graph.edges.filter((e) => keep.has(e.from) && keep.has(e.to));
  const degree = new Map<string, number>();
  for (const e of edges) {
    degree.set(e.from, (degree.get(e.from) ?? 0) + 1);
    degree.set(e.to, (degree.get(e.to) ?? 0) + 1);
  }
  const nodes = graph.nodes
    .filter((n) => keep.has(n.id))
    .map((n) => ({ ...n, degree: degree.get(n.id) ?? 0 }))
    .filter((n) => options.orphans || n.degree > 0);
  return { nodes, edges, truncated: graph.truncated };
}

/**
 * Le voisinage d'une note, à `depth` sauts (le « graphe local » d'une note) :
 * la note, ce qu'elle mentionne, ce qui la mentionne, et ainsi de suite.
 */
export function localGraph(graph: NoteGraph, centerId: string, depth = 1): NoteGraph {
  const near = neighbors(graph.edges);
  const seen = new Set([centerId]);
  let frontier = [centerId];
  for (let d = 0; d < depth; d++) {
    const next: string[] = [];
    for (const id of frontier)
      for (const n of near.get(id) ?? []) {
        if (seen.has(n)) continue;
        seen.add(n);
        next.push(n);
      }
    frontier = next;
  }
  const edges = graph.edges.filter((e) => seen.has(e.from) && seen.has(e.to));
  return { nodes: graph.nodes.filter((n) => seen.has(n.id)), edges, truncated: false };
}

export type Point = { x: number; y: number; vx: number; vy: number; fixed?: boolean };

/** Position de départ : une spirale régulière (stable d'un chargement à l'autre, sans hasard). */
export function initialPositions(count: number, spacing = 18): Point[] {
  return Array.from({ length: count }, (_, i) => {
    const angle = i * 2.399963; // angle d'or : les points ne s'alignent pas
    const r = spacing * Math.sqrt(i + 0.5);
    return { x: Math.cos(angle) * r, y: Math.sin(angle) * r, vx: 0, vy: 0 };
  });
}

export const FORCES = { repulsion: 3000, spring: 0.04, length: 70, gravity: 0.004, damping: 0.82, maxStep: 12 } as const;

/**
 * Un pas de la simulation. `alpha` (de 1 à 0) refroidit le mouvement : la
 * page appelle `tick` à chaque image en baissant `alpha`, et s'arrête quand
 * tout est posé. La répulsion compare toutes les paires : assez rapide jusqu'à
 * quelques milliers de boules (le graphe en garde au plus 2 000).
 */
export function tick(points: Point[], edges: readonly { a: number; b: number }[], alpha: number): void {
  const n = points.length;
  const fx = new Float64Array(n);
  const fy = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const p = points[i]!;
    for (let j = i + 1; j < n; j++) {
      const q = points[j]!;
      let dx = p.x - q.x;
      let dy = p.y - q.y;
      let d2 = dx * dx + dy * dy;
      if (d2 < 0.01) {
        // Deux boules au même endroit : on les écarte d'un rien, toujours dans le même sens.
        dx = (i - j) * 0.1;
        dy = 0.1;
        d2 = dx * dx + dy * dy;
      }
      if (d2 > 250_000) continue; // au-delà de 500 px, la répulsion ne compte plus
      const f = FORCES.repulsion / d2;
      const d = Math.sqrt(d2);
      fx[i]! += (dx / d) * f;
      fy[i]! += (dy / d) * f;
      fx[j]! -= (dx / d) * f;
      fy[j]! -= (dy / d) * f;
    }
  }
  for (const { a, b } of edges) {
    const p = points[a]!;
    const q = points[b]!;
    const dx = q.x - p.x;
    const dy = q.y - p.y;
    const d = Math.max(0.1, Math.sqrt(dx * dx + dy * dy));
    const f = (d - FORCES.length) * FORCES.spring;
    fx[a]! += (dx / d) * f;
    fy[a]! += (dy / d) * f;
    fx[b]! -= (dx / d) * f;
    fy[b]! -= (dy / d) * f;
  }
  for (let i = 0; i < n; i++) {
    const p = points[i]!;
    if (p.fixed) {
      p.vx = 0;
      p.vy = 0;
      continue;
    }
    fx[i]! -= p.x * FORCES.gravity;
    fy[i]! -= p.y * FORCES.gravity;
    p.vx = (p.vx + fx[i]! * alpha) * FORCES.damping;
    p.vy = (p.vy + fy[i]! * alpha) * FORCES.damping;
    const step = Math.hypot(p.vx, p.vy);
    if (step > FORCES.maxStep) {
      p.vx *= FORCES.maxStep / step;
      p.vy *= FORCES.maxStep / step;
    }
    p.x += p.vx;
    p.y += p.vy;
  }
}

/** La boule sous le pointeur (coordonnées du graphe), la plus proche si plusieurs se touchent. */
export function hitTest(points: readonly Point[], radii: readonly number[], x: number, y: number, slack = 4): number | null {
  let best: number | null = null;
  let bestD = Infinity;
  for (let i = 0; i < points.length; i++) {
    const d = Math.hypot(points[i]!.x - x, points[i]!.y - y);
    if (d <= radii[i]! + slack && d < bestD) {
      best = i;
      bestD = d;
    }
  }
  return best;
}
