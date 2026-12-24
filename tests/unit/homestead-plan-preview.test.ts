import { describe, expect, it } from "vitest";
import { planPreview } from "../../src/domains/homestead/plan-preview";

const part = (id: string, name: string, over: Partial<Parameters<typeof planPreview>[0]["parts"][number]> = {}) => ({
  id,
  name,
  kind: "building" as const,
  parentId: null,
  archived: false,
  x: 10,
  y: 10,
  w: 12,
  d: 8,
  rotation: 0,
  ...over,
});

describe("aperçu du plan du Homestead", () => {
  const terrain = { width: 100, depth: 60, outline: null };

  it("dessine le terrain et l'emprise des parties posées dessus, les plus grandes d'abord", () => {
    const preview = planPreview({
      terrain,
      parts: [
        part("serre", "Serre", { x: 40, y: 20, w: 4, d: 3 }),
        part("maison", "Maison"),
        part("cuisine", "Cuisine", { kind: "room", parentId: "maison" }),
        part("ancien", "Ancien abri", { archived: true }),
      ],
      lines: [],
    });
    expect(preview.parts.map((p) => p.id)).toEqual(["maison", "serre"]);
    expect(preview.parts[0]!.points).toBe("10,10 22,10 22,18 10,18");
    expect(preview.terrain).toBe("0,0 100,0 100,60 0,60");
    // Une marge de 4 % du plus grand côté autour du terrain.
    expect(preview.viewBox).toBe("-4 -4 108 68");
    expect(preview.summary).toBe("Plan vu du ciel : 2 parties sur le terrain (Serre, Maison) ; aucun réseau tracé.");
  });

  it("une partie tournée garde son emprise tournée, et le cadre s'élargit à ce qui dépasse", () => {
    const preview = planPreview({ terrain, parts: [part("grange", "Grange", { x: 95, y: 20, w: 10, d: 4, rotation: 90 })], lines: [] });
    expect(preview.parts[0]!.points).toBe("102,17 102,27 98,27 98,17");
    expect(preview.viewBox.split(" ").map(Number)[2]).toBeGreaterThan(108);
  });

  it("trace les réseaux avec leur couleur et leur trait, et les compte par calque", () => {
    const preview = planPreview({
      terrain,
      parts: [part("maison", "Maison")],
      lines: [
        {
          id: "l1",
          network: "water",
          kind: "potable",
          points: [
            [0, 0],
            [10, 10],
          ],
        },
        {
          id: "l2",
          network: "power",
          kind: "production",
          points: [
            [5, 5],
            [20, 5],
            [20, 30],
          ],
        },
        {
          id: "l3",
          network: "water",
          kind: "rain",
          points: [
            [1, 1],
            [2, 2],
          ],
        },
      ],
    });
    expect(preview.networks).toEqual({ water: 2, power: 1, heat: 0, waste: 0 });
    expect(preview.lines[0]).toMatchObject({ network: "water", dash: "7 3", points: "0,0 10,10" });
    expect(preview.lines[1]).toMatchObject({ dash: null, points: "5,5 20,5 20,30" });
    expect(preview.summary).toContain("réseaux tracés : eau (2), électricité (1)");
  });

  it("un plan vide le dit", () => {
    const preview = planPreview({ terrain, parts: [], lines: [] });
    expect(preview.parts).toEqual([]);
    expect(preview.summary).toBe("Plan vu du ciel : rien n'est encore posé sur le terrain.");
  });
});
