import { describe, expect, it } from "vitest";
import { footprint, placeInParent, roofShape, rotateAround, type RoofKind, type RoofShape } from "@/domains/homestead/plan-geometry";

/** Plan 3D : une pièce tourne avec son bâtiment, et les toits ont de vrais pans. Fonctions pures. */
describe("rotation autour d'un parent", () => {
  it("fait tourner le centre et ajoute l'angle, au centimètre près", () => {
    // Une pièce de 2 × 2 m à l'est du centre (10, 10) d'un bâtiment, tournée d'un quart de tour : elle passe au sud.
    const room = rotateAround({ x: 13, y: 9, w: 2, d: 2, rotation: 0 }, [10, 10], 90);
    expect(room).toEqual({ x: 9, y: 13, w: 2, d: 2, rotation: 90 });
    expect(rotateAround({ x: 0, y: 0, w: 1, d: 1, rotation: 350 }, [5, 5], 20).rotation).toBe(10);
    expect(rotateAround({ x: 0, y: 0, w: 1, d: 1, rotation: 10 }, [5, 5], -30).rotation).toBe(340);
    // Un tour complet ramène la pièce à sa place.
    expect(rotateAround(rotateAround({ x: 3.2, y: 1.7, w: 4, d: 3, rotation: 15 }, [6, 4], 200), [6, 4], 160)).toEqual({
      x: 3.2,
      y: 1.7,
      w: 4,
      d: 3,
      rotation: 15,
    });
  });

  it("garde une pièce dans son bâtiment quand le bâtiment tourne", () => {
    const building = { x: 10, y: 10, w: 12, d: 8, rotation: 0 };
    const room = { x: 10.5, y: 10.5, w: 4, d: 3, rotation: 0 };
    const turned = 35;
    const movedBuilding = { ...building, rotation: turned };
    const movedRoom = rotateAround(room, [16, 14], turned);
    // Chaque coin de la pièce tournée reste dans l'emprise du bâtiment tourné.
    const outline = footprint(movedBuilding);
    for (const [x, y] of footprint(movedRoom)) {
      const [ax, ay] = outline[0]!;
      const [bx, by] = outline[1]!;
      const [dx, dy] = outline[3]!;
      const u = ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / ((bx - ax) ** 2 + (by - ay) ** 2);
      const v = ((x - ax) * (dx - ax) + (y - ay) * (dy - ay)) / ((dx - ax) ** 2 + (dy - ay) ** 2);
      expect(u).toBeGreaterThanOrEqual(-0.001);
      expect(u).toBeLessThanOrEqual(1.001);
      expect(v).toBeGreaterThanOrEqual(-0.001);
      expect(v).toBeLessThanOrEqual(1.001);
    }
  });

  it("pose une pièce neuve dans le repère d'un bâtiment tourné", () => {
    const building = { x: 0, y: 0, w: 10, d: 10, rotation: 90 };
    // À 50 cm du coin nord-ouest du bâtiment non tourné : après un quart de tour, près du coin nord-est.
    expect(placeInParent(building, { x: 0.5, y: 0.5, w: 2, d: 2 })).toEqual({ x: 7.5, y: 0.5, w: 2, d: 2, rotation: 90 });
    expect(placeInParent({ ...building, rotation: 0 }, { x: 0.5, y: 0.5, w: 2, d: 2 })).toEqual({
      x: 0.5,
      y: 0.5,
      w: 2,
      d: 2,
      rotation: 0,
    });
  });
});

type Vec = [number, number, number];
const at = (shape: RoofShape, i: number): Vec => [shape.positions[i * 3]!, shape.positions[i * 3 + 1]!, shape.positions[i * 3 + 2]!];
const sub = (a: Vec, b: Vec): Vec => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: Vec, b: Vec): Vec => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

function triangles(shape: RoofShape, list: number[]) {
  const out: { normal: Vec; centroid: Vec }[] = [];
  for (let i = 0; i < list.length; i += 3) {
    const [a, b, c] = [at(shape, list[i]!), at(shape, list[i + 1]!), at(shape, list[i + 2]!)];
    out.push({
      normal: cross(sub(b, a), sub(c, a)),
      centroid: [(a[0] + b[0] + c[0]) / 3, (a[1] + b[1] + c[1]) / 3, (a[2] + b[2] + c[2]) / 3],
    });
  }
  return out;
}

describe("toits", () => {
  const kinds: RoofKind[] = ["gable", "hip", "shed"];

  it.each(kinds)("toit %s : chaque face regarde dehors, les pans vers le ciel", (kind) => {
    const shape = roofShape(kind, 12, 8, 0.4);
    expect(shape.positions.length % 3).toBe(0);
    for (const i of [...shape.slope, ...shape.gable]) expect(i).toBeLessThan(shape.positions.length / 3);
    for (const { normal, centroid } of triangles(shape, shape.slope)) {
      expect(normal[1]).toBeGreaterThan(0);
      // Un appentis n'a qu'un pan, penché d'un seul côté : « dehors » n'a de sens qu'à deux pans ou plus.
      if (kind !== "shed") expect(normal[0] * centroid[0] + normal[2] * centroid[2]).toBeGreaterThanOrEqual(-1e-9);
    }
    for (const { normal, centroid } of triangles(shape, shape.gable)) {
      expect(Math.abs(normal[1])).toBeLessThan(1e-9);
      expect(normal[0] * centroid[0] + normal[2] * centroid[2]).toBeGreaterThan(0);
    }
  });

  it("un toit à quatre pans a un faîtage plus court que la maison, un toit à deux pans ses pignons", () => {
    const hip = roofShape("hip", 12, 8, 0.4);
    const ridge = hip.positions.filter((_, i) => i % 3 === 0).slice(4, 6);
    expect(Math.abs(ridge[1]! - ridge[0]!)).toBeCloseTo(hip.length - hip.span, 6);
    expect(hip.gable).toEqual([]);

    const gable = roofShape("gable", 12, 8, 0.4);
    expect(gable.gable).toHaveLength(6);
    // Le pan passe par le haut des murs : à l'aplomb du mur, il est à hauteur 0 ; le débord descend dessous.
    const ys = gable.positions.filter((_, i) => i % 3 === 1);
    expect(Math.min(...ys)).toBeLessThan(0);
    expect(Math.max(...ys)).toBeCloseTo(gable.rise - (gable.rise * 0.4) / (gable.span / 2), 6);
    // Un carré en quatre pans : une pyramide (faîtage nul).
    const square = roofShape("hip", 8, 8, 0.4);
    expect(square.positions[12]).toBeCloseTo(square.positions[15]!, 9);
  });
});
