import { describe, expect, it } from "vitest";
import {
  amountLabel,
  catalog,
  defaultPanePosition,
  paneHeight,
  levelName,
  lineKindsOf,
  LINE_KINDS,
  NETWORK_IDS,
  panesFor,
  PART_KIND_IDS,
  PART_KINDS,
} from "@/domains/homestead/plan-format";
import {
  aboveGroundHeight,
  brush,
  flatRelief,
  footprint,
  heightAt,
  insideTerrain,
  levelBases,
  nextLevel,
  polygonArea,
  reliefFits,
  reliefSize,
  rigoleSlope,
} from "@/domains/homestead/plan-geometry";
import { solarPosition, sunDirection, sunInstant } from "@/domains/homestead/sun";
import {
  breakdownByPart,
  cadenceLabel,
  calendarDue,
  compareHeatOptions,
  estimateHeatNeed,
  networkTotals,
  outOfRange,
  partDisplay,
  rangeLabel,
  type FlowLite,
} from "@/domains/homestead/plan-calc";
import { heatedArea } from "@/domains/homestead/plan-view";
import { NETWORKS_FOR_EVENTS, PART_KINDS_FOR_EVENTS } from "@/lib/events/catalog";

describe("plan 3D : catalogue", () => {
  it("le journal connaît exactement les sortes de parties et les réseaux du plan", () => {
    expect([...PART_KINDS_FOR_EVENTS].sort()).toEqual([...PART_KIND_IDS].sort());
    expect([...NETWORKS_FOR_EVENTS].sort()).toEqual([...NETWORK_IDS].sort());
  });

  it("le catalogue d'ajout range chaque sorte dans un groupe, sauf la pièce (dans un bâtiment) et le meuble (dans une pièce)", () => {
    const kinds = catalog().flatMap((g) => g.kinds.map((k) => k.kind));
    expect(kinds).not.toContain("room");
    expect(kinds).not.toContain("furniture");
    expect(kinds).toEqual(expect.arrayContaining(["outdoor_room", "kiosk", "fountain", "well", "pool", "garden_bed", "solar"]));
    expect(new Set(kinds).size).toBe(PART_KIND_IDS.length - 2);
  });

  it("chaque sorte a des dimensions plausibles", () => {
    for (const kind of PART_KIND_IDS) {
      const d = PART_KINDS[kind];
      expect(d.w).toBeGreaterThan(0);
      expect(d.d).toBeGreaterThan(0);
      expect(d.h).toBeGreaterThan(0);
    }
  });

  it("chaque sorte de ligne appartient à un réseau, avec une légende", () => {
    for (const network of NETWORK_IDS) expect(lineKindsOf(network).length).toBeGreaterThan(0);
    expect(LINE_KINDS.rigole.network).toBe("water");
    expect(LINE_KINDS.grid.dash).not.toBeNull();
  });

  it("les fenêtres d'une partie : planifiée → à faire et budget ; bac → plantes et eau", () => {
    expect(panesFor("tree", false)).toEqual(["overview", "energy", "care", "actions"]);
    expect(panesFor("garden_bed", true)).toEqual(["overview", "energy", "care", "actions", "todo", "budget", "finds", "plants", "water"]);
    expect(panesFor("pool", true)).toContain("water");
    expect(defaultPanePosition(0, 1200)).toEqual({ x: 16, y: 60 });
    // Six fenêtres dans une vue de 720 px : trois rangées de 196 px.
    expect(defaultPanePosition(3, 1200, 720, 6)).toEqual({ x: 864, y: 256 });
    expect(paneHeight(300, 8)).toBe(120);
  });

  it("nomme les niveaux et les quantités", () => {
    expect(levelName(0)).toBe("Rez-de-chaussée");
    expect(levelName(1)).toBe("Étage");
    expect(levelName(2)).toBe("2ᵉ étage");
    expect(levelName(-1)).toBe("Sous-sol");
    expect(levelName(-2)).toBe("2ᵉ sous-sol");
    expect(amountLabel("power", 4.123)).toBe("4,1 kWh");
    expect(amountLabel("water", 320.4)).toBe("320 L");
  });
});

describe("plan 3D : géométrie", () => {
  it("tourne une emprise autour de son centre", () => {
    const corners = footprint({ x: 0, y: 0, w: 4, d: 2, rotation: 90 });
    expect(corners).toEqual([
      [3, -1],
      [3, 3],
      [1, 3],
      [1, -1],
    ]);
    expect(polygonArea(corners)).toBe(8);
  });

  it("une partie doit tenir sur le terrain, rectangle ou vrais contours", () => {
    const rect = { width: 20, depth: 10, outline: null };
    expect(insideTerrain({ x: 0, y: 0, w: 20, d: 10, rotation: 0 }, rect)).toBe(true);
    expect(insideTerrain({ x: 18, y: 0, w: 4, d: 2, rotation: 0 }, rect)).toBe(false);
    const triangle = {
      width: 20,
      depth: 20,
      outline: [
        [0, 0],
        [20, 0],
        [0, 20],
      ] as [number, number][],
    };
    expect(insideTerrain({ x: 1, y: 1, w: 4, d: 4, rotation: 0 }, triangle)).toBe(true);
    expect(insideTerrain({ x: 12, y: 12, w: 4, d: 4, rotation: 0 }, triangle)).toBe(false);
  });

  it("interpole le relief et le modèle au pinceau", () => {
    const size = reliefSize(8, 4, 2);
    expect(size).toEqual({ cols: 5, rows: 3 });
    const flat = flatRelief(8, 4, 2);
    expect(reliefFits(flat, 8, 4, 2)).toBe(true);
    expect(heightAt(null, 2, 3, 3)).toBe(0);
    const slope = flat.map((row) => row.map((_, c) => c * 100));
    expect(heightAt(slope, 2, 3, 1)).toBeCloseTo(1.5);
    const raised = brush(flat, 2, [4, 2], { radius: 3, mode: "raise", amountCm: 30 });
    expect(raised[1]![2]).toBe(30);
    expect(raised[0]![0]).toBe(0);
    expect(flat[1]![2]).toBe(0);
    const flattened = brush(slope, 2, [4, 2], { radius: 10, mode: "flatten" });
    expect(Math.abs(flattened[1]![4]! - 200)).toBeLessThan(Math.abs(slope[1]![4]! - 200));
  });

  it("signale une rigole qui remonterait", () => {
    const relief = flatRelief(10, 4, 2).map((row) => row.map((_, c) => (c >= 3 ? 50 : 100 - c * 20)));
    const report = rigoleSlope(
      [
        [0, 2],
        [4, 2],
        [8, 2],
      ],
      relief,
      2,
    );
    expect(report.uphill).toEqual([]);
    expect(report.drop).toBeCloseTo(0.5);
    const up = rigoleSlope(
      [
        [8, 2],
        [0, 2],
      ],
      relief,
      2,
    );
    expect(up.uphill).toEqual([{ segment: 0, riseCm: 50 }]);
    expect(up.slopePct).toBe(-6.2);
  });

  it("empile les niveaux : étages au-dessus du sol, sous-sols en dessous", () => {
    const levels = [
      { level: 0, name: "Rez", heightM: 3 },
      { level: 1, name: "Étage", heightM: 2.8 },
      { level: -1, name: "Cave", heightM: 2.4 },
    ];
    const bases = levelBases(levels);
    expect(bases.get(0)).toBe(0);
    expect(bases.get(1)).toBe(3);
    expect(bases.get(-1)).toBe(-2.4);
    expect(aboveGroundHeight(levels)).toBe(5.8);
    expect(nextLevel(levels, "up")).toBe(2);
    expect(nextLevel(levels, "down")).toBe(-2);
    expect(nextLevel([{ level: 6, name: "x", heightM: 3 }], "up")).toBeNull();
  });
});

describe("plan 3D : soleil", () => {
  it("à Bruxelles, le 21 juin vers 13 h 40, le soleil est plein sud et haut", () => {
    const sun = solarPosition(sunInstant("2026-06-21", 13.7), 50.85, 4.35);
    expect(sun.azimuth).toBeGreaterThan(170);
    expect(sun.azimuth).toBeLessThan(190);
    expect(sun.elevation).toBeGreaterThan(61);
    expect(sun.elevation).toBeLessThan(64);
  });

  it("le matin à l'est, le soir à l'ouest, la nuit sous l'horizon", () => {
    expect(solarPosition(sunInstant("2026-06-21", 7), 50.85, 4.35).azimuth).toBeLessThan(110);
    expect(solarPosition(sunInstant("2026-06-21", 19), 50.85, 4.35).azimuth).toBeGreaterThan(260);
    expect(solarPosition(sunInstant("2026-12-21", 23), 50.85, 4.35).elevation).toBeLessThan(0);
    const winterNoon = solarPosition(sunInstant("2026-12-21", 12.7), 50.85, 4.35).elevation;
    expect(winterNoon).toBeGreaterThan(14);
    expect(winterNoon).toBeLessThan(17);
  });

  it("donne la direction du soleil dans le repère du plan (le sud vers le bas)", () => {
    const south = sunDirection({ azimuth: 180, elevation: 0 });
    expect(south.y).toBeCloseTo(1);
    expect(south.x).toBeCloseTo(0);
    const rotated = sunDirection({ azimuth: 180, elevation: 0 }, 90);
    expect(rotated.x).toBeCloseTo(1);
  });
});

describe("plan 3D : bilans", () => {
  const parts = [
    { id: "maison", name: "Maison", kind: "building", parentId: null, level: 0 },
    { id: "cuisine", name: "Cuisine", kind: "room", parentId: "maison", level: 0 },
    { id: "chambre", name: "Chambre", kind: "room", parentId: "maison", level: 1 },
    { id: "toit", name: "Panneaux", kind: "solar", parentId: null, level: 0 },
    { id: "batterie", name: "Batterie", kind: "battery", parentId: null, level: 0 },
  ];
  const flows: FlowLite[] = [
    { partId: "cuisine", network: "power", direction: "consume", perDay: 4.1, capacity: null },
    { partId: "chambre", network: "power", direction: "consume", perDay: 1.4, capacity: null },
    { partId: "maison", network: "power", direction: "consume", perDay: 6.4, capacity: null },
    { partId: "toit", network: "power", direction: "produce", perDay: 8, capacity: null },
    { partId: "batterie", network: "power", direction: "store", perDay: 0, capacity: 30 },
  ];

  it("additionne production, consommation, réserve et autonomie", () => {
    const t = networkTotals(flows, "power");
    expect(t).toEqual({ produce: 8, consume: 11.9, capacity: 30, balance: -3.9, autonomyDays: 7, coveragePct: 67 });
    expect(networkTotals(flows, "water").autonomyDays).toBeNull();
  });

  it("détaille un bâtiment niveau par niveau, pièce par pièce", () => {
    const rows = breakdownByPart(flows, parts, "power");
    expect(rows[0]).toMatchObject({ partId: "maison", consume: 11.9 });
    expect(rows[0]!.levels).toEqual([
      { level: 1, rooms: [{ partId: "chambre", name: "Chambre", consume: 1.4, produce: 0 }] },
      {
        level: 0,
        rooms: [
          { partId: "maison", name: "Parties communes", consume: 6.4, produce: 0 },
          { partId: "cuisine", name: "Cuisine", consume: 4.1, produce: 0 },
        ],
      },
    ]);
    expect(rows[1]).toMatchObject({ partId: "toit", produce: 8 });
    expect(rows.find((r) => r.partId === "batterie")).toBeUndefined();
  });

  it("compare les chauffages sur dix ans", () => {
    expect(estimateHeatNeed(150)).toBe(9000);
    const cmp = compareHeatOptions(
      [
        { id: "pac", name: "PAC", installCents: 1_200_000, efficiency: 3.5, freeShare: 0, energyPriceCents: 30 },
        { id: "bois", name: "Bois", installCents: 500_000, efficiency: 0.8, freeShare: 0, energyPriceCents: 7 },
      ],
      9000,
    );
    expect(cmp.map((c) => c.id)).toEqual(["bois", "pac"]);
    expect(cmp[0]).toMatchObject({ inputKwh: 11250, yearlyCents: 78750, tenYearCents: 1_287_500 });
    expect(cmp[1]).toMatchObject({ inputKwh: 2571, yearlyCents: 77130 });
  });

  it("surface chauffée : l'emprise d'un bâtiment par niveau hors sol", () => {
    const building = { kind: "building", w: 10, d: 8, levels: [{ level: 0 }, { level: 1 }, { level: -1 }] };
    expect(heatedArea([building, { kind: "solar", w: 10, d: 4, levels: [] }] as never)).toBe(160);
  });
});

describe("plan 3D : moments du projet", () => {
  const parts = [
    { id: "a", parentId: null, space: null },
    { id: "b", parentId: null, space: { status: "done", phase: 1 } },
    { id: "c", parentId: null, space: { status: "works", phase: 2 } },
    { id: "d", parentId: "c", space: null },
    { id: "e", parentId: null, space: { status: "idea", phase: 4 } },
  ];
  it("aujourd'hui : ce qui n'est pas fait est en fantôme, une pièce suit son bâtiment", () => {
    expect(partDisplay(parts, "today")).toEqual({ a: "normal", b: "normal", c: "ghost", d: "ghost", e: "ghost" });
  });
  it("jusqu'à une phase : le plus tard est caché", () => {
    expect(partDisplay(parts, 2)).toEqual({ a: "normal", b: "normal", c: "normal", d: "normal", e: "hidden" });
  });
  it("tout le projet : tout est plein", () => {
    expect(Object.values(partDisplay(parts, "all")).every((d) => d === "normal")).toBe(true);
  });
});

describe("plan 3D : entretien", () => {
  it("une règle au calendrier attend son délai et sa saison", () => {
    const weekly = { everyDays: 7, months: [5, 6, 7, 8, 9], lastDoneOn: "2026-06-01", createdOn: "2026-05-01" };
    expect(calendarDue(weekly, "2026-06-05")).toBe(false);
    expect(calendarDue(weekly, "2026-06-08")).toBe(true);
    expect(calendarDue(weekly, "2026-12-08")).toBe(false);
    expect(calendarDue({ ...weekly, lastDoneOn: null }, "2026-07-01")).toBe(true);
  });

  it("une mesure illisible n'est jamais une alerte", () => {
    expect(outOfRange("7.3", 7, 7.6)).toBe(false);
    expect(outOfRange("6,8", 7, 7.6)).toBe(true);
    expect(outOfRange(29, null, 28)).toBe(true);
    expect(outOfRange("unavailable", 7, 7.6)).toBeNull();
    expect(outOfRange(null, 7, null)).toBeNull();
  });

  it("dit la cadence et les limites en français", () => {
    expect(cadenceLabel(7, [5, 6, 7, 8, 9])).toBe("chaque semaine · mai à sept.");
    expect(cadenceLabel(30, [])).toBe("chaque mois");
    expect(cadenceLabel(14, [4, 10])).toBe("tous les 14 jours · avr., oct.");
    expect(rangeLabel(7, 7.6)).toBe("entre 7 et 7,6");
    expect(rangeLabel(null, 28, "°C")).toBe("au plus 28 °C");
    expect(rangeLabel(20, null, "%")).toBe("au moins 20 %");
  });
});

describe("réseau d'un capteur d'après son unité", () => {
  it("propose l'électricité, l'eau ou les déchets, et rien pour une température", async () => {
    const { networkForUnit } = await import("@/domains/homestead/plan-format");
    expect(networkForUnit("kWh")).toBe("power");
    expect(networkForUnit(" W ")).toBe("power");
    expect(networkForUnit("m³")).toBe("water");
    expect(networkForUnit("L/min")).toBe("water");
    expect(networkForUnit("kg")).toBe("waste");
    expect(networkForUnit("°C")).toBeNull();
    expect(networkForUnit(null)).toBeNull();
  });
});
