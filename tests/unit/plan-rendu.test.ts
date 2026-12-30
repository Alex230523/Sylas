import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { archSurround, crownBlobs, seeded } from "@/components/homestead/plan/details";
import { skyKind } from "@/components/homestead/plan/look";
import { boxUvInMeters, roofUvInMeters } from "@/components/homestead/plan/surfaces";

/** Rendu soigné du plan 3D (30/12/2026) : les parties pures — le ciel selon le soleil, les matières à l'échelle. */
describe("rendu soigné du plan", () => {
  it("le ciel suit la hauteur du soleil : jour, soleil bas, nuit", () => {
    expect(skyKind(59)).toBe("day");
    expect(skyKind(12)).toBe("day");
    expect(skyKind(8)).toBe("low");
    expect(skyKind(0)).toBe("night");
    expect(skyKind(-20)).toBe("night");
  });

  it("un pavé reçoit ses matières en mètres : un mur de 8 m répète le dessin, il ne l'étire pas", () => {
    const wall = new THREE.BoxGeometry(8, 3, 0.3);
    boxUvInMeters(wall, 2);
    const uv = wall.attributes.uv!;
    const perFace = uv.count / 6;
    const face = (index: number) => {
      let u = 0;
      let v = 0;
      for (let i = index * perFace; i < (index + 1) * perFace; i++) {
        u = Math.max(u, uv.getX(i));
        v = Math.max(v, uv.getY(i));
      }
      return [u, v];
    };
    // Façade (+z) : largeur × hauteur ; pignon (+x) : profondeur × hauteur ; dessus (+y) : largeur × profondeur.
    const close = (got: number[], want: number[]) => got.forEach((value, i) => expect(value).toBeCloseTo(want[i]!, 5));
    close(face(4), [4, 1.5]);
    close(face(0), [0.15, 1.5]);
    close(face(2), [4, 0.15]);
  });

  it("un pan de toit : les rangs de tuiles suivent la pente, pas la hauteur", () => {
    // Un pan à 45° qui monte de 2 m : sa longueur le long de la pente est 2√2.
    const pan = new THREE.BufferGeometry();
    pan.setAttribute("position", new THREE.Float32BufferAttribute([0, 0, 2, 6, 0, 2, 6, 2, 0, 0, 0, 2, 6, 2, 0, 0, 2, 0], 3));
    pan.computeVertexNormals();
    roofUvInMeters(pan, 1);
    const uv = pan.attributes.uv!;
    const us = Array.from({ length: uv.count }, (_, i) => uv.getX(i));
    const vs = Array.from({ length: uv.count }, (_, i) => uv.getY(i));
    expect(Math.max(...us)).toBeCloseTo(6, 5);
    expect(Math.max(...vs)).toBeCloseTo(2 * Math.SQRT2, 5);
    expect(Math.min(...vs)).toBeCloseTo(0, 5);
  });
  it("un arbre garde sa silhouette d'un affichage à l'autre, et deux arbres n'ont pas la même", () => {
    const first = crownBlobs(seeded("verger:1"));
    expect(crownBlobs(seeded("verger:1"))).toEqual(first);
    expect(crownBlobs(seeded("verger:2"))).not.toEqual(first);
    // Le houppier tient dans sa place : aucune masse ne déborde de plus de 10 % de la largeur ou de la hauteur prévues.
    for (const blob of first) {
      expect(Math.hypot(blob.x, blob.z) + blob.r).toBeLessThanOrEqual(0.6);
      expect(Math.abs(blob.y) + blob.r).toBeLessThanOrEqual(0.6);
      expect(Math.abs(blob.shade)).toBeLessThanOrEqual(1);
    }
  });

  it("l'encadrement d'une arcade entoure l'ouverture sans la boucher", () => {
    const frame = archSurround(1.2, 2, 0.14, 0.07);
    frame.computeBoundingBox();
    const box = frame.boundingBox!;
    expect(box.max.x - box.min.x).toBeCloseTo(1.2 + 2 * 0.14, 5);
    expect(box.max.y).toBeCloseTo(2 + 0.14, 5);
    expect(box.max.z - box.min.z).toBeCloseTo(0.07, 5);
    // Aucun sommet à l'intérieur de l'ouverture (hors de son bord).
    const p = frame.attributes.position!;
    for (let i = 0; i < p.count; i++) {
      const inside = Math.abs(p.getX(i)) < 0.59 && p.getY(i) > 0.01 && p.getY(i) < 1.39;
      expect(inside).toBe(false);
    }
  });
});
