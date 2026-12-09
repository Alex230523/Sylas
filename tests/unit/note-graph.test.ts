import { describe, expect, it } from "vitest";
import {
  FORCES,
  filterGraph,
  hitTest,
  initialPositions,
  localGraph,
  neighbors,
  nodeRadius,
  tick,
  type GraphNode,
  type NoteGraph,
} from "@/domains/notes/graph-format";

/** Graphe des notes (ADR 0041) : voisins, filtres, graphe local, mise en place par forces. Données fictives. */

const node = (id: string, kind = "note", degree = 0): GraphNode => ({ id, kind, title: id, category: null, pinned: false, degree });
// a — b — c (notes), b — t (une tâche), d isolée.
const graph: NoteGraph = {
  nodes: [node("a", "note", 1), node("b", "note", 3), node("c", "note", 1), node("t", "task", 1), node("d")],
  edges: [
    { from: "a", to: "b" },
    { from: "b", to: "c" },
    { from: "b", to: "t" },
  ],
  truncated: false,
};

describe("graphe des notes", () => {
  it("grossit une boule avec ses liens, et une note plus qu'un autre élément", () => {
    expect(nodeRadius({ kind: "note", degree: 9 })).toBeGreaterThan(nodeRadius({ kind: "note", degree: 1 }));
    expect(nodeRadius({ kind: "note", degree: 0 })).toBeGreaterThan(nodeRadius({ kind: "task", degree: 0 }));
    // Plafonnée : une note reliée à tout ne mange pas l'écran.
    expect(nodeRadius({ kind: "note", degree: 10_000 })).toBeLessThanOrEqual(19);
  });

  it("donne les voisins dans les deux sens", () => {
    const near = neighbors(graph.edges);
    expect([...near.get("b")!].sort()).toEqual(["a", "c", "t"]);
    expect([...near.get("a")!]).toEqual(["b"]);
    expect(near.has("d")).toBe(false);
  });

  it("montre ou cache les éléments mentionnés et les notes sans lien, en recomptant les liens", () => {
    const onlyNotes = filterGraph(graph, { items: false, orphans: true });
    expect(onlyNotes.nodes.map((n) => n.id)).toEqual(["a", "b", "c", "d"]);
    expect(onlyNotes.nodes.find((n) => n.id === "b")!.degree).toBe(2);
    expect(onlyNotes.edges).toHaveLength(2);
    const linked = filterGraph(graph, { items: true, orphans: false });
    expect(linked.nodes.map((n) => n.id)).toEqual(["a", "b", "c", "t"]);
  });

  it("le graphe local s'arrête au nombre de sauts demandé", () => {
    expect(localGraph(graph, "a", 1).nodes.map((n) => n.id)).toEqual(["a", "b"]);
    expect(
      localGraph(graph, "a", 2)
        .nodes.map((n) => n.id)
        .sort(),
    ).toEqual(["a", "b", "c", "t"]);
    expect(localGraph(graph, "d", 2).nodes.map((n) => n.id)).toEqual(["d"]);
  });

  it("part d'une spirale stable, sans deux boules au même endroit", () => {
    const a = initialPositions(50);
    expect(initialPositions(50)).toEqual(a);
    const keys = new Set(a.map((p) => `${p.x.toFixed(3)},${p.y.toFixed(3)}`));
    expect(keys.size).toBe(50);
  });

  it("rapproche deux notes reliées et éloigne deux notes sans lien", () => {
    const run = (linked: boolean) => {
      const points = [
        { x: -200, y: 0, vx: 0, vy: 0 },
        { x: 200, y: 0, vx: 0, vy: 0 },
      ];
      let alpha = 1;
      for (let i = 0; i < 400; i++, alpha *= 0.99) tick(points, linked ? [{ a: 0, b: 1 }] : [], alpha);
      return Math.hypot(points[0]!.x - points[1]!.x, points[0]!.y - points[1]!.y);
    };
    const together = run(true);
    expect(together).toBeLessThan(FORCES.length * 1.6);
    expect(together).toBeGreaterThan(FORCES.length * 0.4);
    expect(run(false)).toBeGreaterThan(together);
  });

  it("ne bouge pas une boule tenue par le pointeur", () => {
    const points = [
      { x: 0, y: 0, vx: 0, vy: 0, fixed: true },
      { x: 5, y: 0, vx: 0, vy: 0 },
    ];
    tick(points, [{ a: 0, b: 1 }], 1);
    expect(points[0]).toMatchObject({ x: 0, y: 0 });
    expect(points[1]!.x).not.toBe(5);
  });

  it("trouve la boule sous le pointeur, la plus proche si deux se touchent", () => {
    const points = [
      { x: 0, y: 0, vx: 0, vy: 0 },
      { x: 10, y: 0, vx: 0, vy: 0 },
    ];
    expect(hitTest(points, [8, 8], 7, 0)).toBe(1);
    expect(hitTest(points, [8, 8], 2, 0)).toBe(0);
    expect(hitTest(points, [8, 8], 100, 100)).toBeNull();
  });
});
