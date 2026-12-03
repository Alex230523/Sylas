import type { Queryable } from "../../lib/db";
import { listEntities } from "../home/entities";
import { controlRefusal } from "../home/format";
import { listListings } from "./land";
import { listMaintenance, type MaintenanceRule } from "./maintenance";
import { listPlants } from "./plants";
import {
  getRelief,
  getTerrain,
  listParts,
  panePositions,
  spaceSteps,
  type PanePosition,
  type PlanPart,
  type TerrainSettings,
} from "./plan";
import { compareHeatOptions, estimateHeatNeed, type HeatComparison } from "./plan-calc";
import type { Relief } from "./plan-geometry";
import { listFlows, listHeatOptions, listLines, type HeatOption, type PlanFlow, type PlanLine } from "./plan-networks";
import { listSpaces } from "./spaces";

/**
 * Tout ce que la page du plan 3D affiche, en une lecture (lot 10). Le plan
 * appartient à une seule personne et reste petit : tout part au navigateur,
 * qui dessine, filtre et ouvre les fenêtres sans repasser par le serveur.
 */
export type PlanEntity = { entityId: string; name: string; domain: string; state: string; unit: string | null; controllable: boolean };

export type PlanView = {
  terrain: TerrainSettings;
  relief: Relief | null;
  parts: PlanPart[];
  archived: { id: string; name: string; kind: string }[];
  lines: PlanLine[];
  flows: PlanFlow[];
  rules: (MaintenanceRule & { value: string | null; unit: string | null })[];
  heat: { options: HeatOption[]; needKwh: number; estimated: boolean; heatedM2: number; comparison: HeatComparison[] };
  panes: Record<string, PanePosition[]>;
  /** Étapes (tâches) de chaque espace planifié. */
  steps: Record<string, { id: string; title: string; status: string; dueOn: string | null }[]>;
  /** Plantes de chaque espace (bacs, serre, verger). */
  plants: Record<string, { id: string; name: string; status: string; sow: number[]; plant: number[]; harvest: number[] }[]>;
  /** Appareils de Home Assistant par zone (pour les parties reliées à une zone). */
  entities: Record<string, PlanEntity[]>;
  /** Valeur actuelle du capteur de chaque flux relié. */
  flowReal: Record<string, { state: string; unit: string | null }>;
  /** Espaces du lot 7 pas encore posés sur le plan (pour les relier). */
  freeSpaces: { id: string; name: string }[];
  areas: string[];
  listings: { id: string; title: string }[];
};

/** Surface chauffée : l'emprise de chaque bâtiment, une fois par niveau hors sol. */
export function heatedArea(parts: PlanPart[]): number {
  return Math.round(
    parts
      .filter((p) => p.kind === "building")
      .reduce((sum, p) => sum + p.w * p.d * Math.max(1, p.levels.filter((l) => l.level >= 0).length), 0),
  );
}

export async function loadPlanView(db: Queryable): Promise<PlanView> {
  const [terrain, relief, parts, archivedParts, lines, flows, rules, options, panes, plants, entities, spaces, listings] =
    await Promise.all([
      getTerrain(db),
      getRelief(db),
      listParts(db),
      listParts(db, { archived: true }),
      listLines(db),
      listFlows(db),
      listMaintenance(db),
      listHeatOptions(db),
      panePositions(db),
      listPlants(db),
      listEntities(db),
      listSpaces(db),
      listListings(db),
    ]);
  const byEntity = new Map(entities.map((e) => [e.entityId, e]));
  const heatedM2 = heatedArea(parts);
  const needKwh = terrain.heatNeedKwh ?? estimateHeatNeed(heatedM2);

  const steps: PlanView["steps"] = {};
  for (const p of parts) {
    if (!p.spaceId) continue;
    steps[p.spaceId] = (await spaceSteps(db, p.spaceId)).map((t) => ({ id: t.id, title: t.title, status: t.status, dueOn: t.dueOn }));
  }
  const plantsBySpace: PlanView["plants"] = {};
  for (const plant of plants) {
    if (!plant.spaceId) continue;
    (plantsBySpace[plant.spaceId] ??= []).push({
      id: plant.id,
      name: plant.name,
      status: plant.status,
      sow: plant.sowMonths,
      plant: plant.plantMonths,
      harvest: plant.harvestMonths,
    });
  }
  const byArea: PlanView["entities"] = {};
  for (const e of entities) {
    if (!e.area) continue;
    (byArea[e.area] ??= []).push({
      entityId: e.entityId,
      name: e.name,
      domain: e.domain,
      state: e.state,
      unit: e.attributes.unit ?? null,
      controllable: controlRefusal(e) === null,
    });
  }
  const flowReal: PlanView["flowReal"] = {};
  for (const f of flows) {
    const e = f.haEntityId ? byEntity.get(f.haEntityId) : undefined;
    if (e) flowReal[f.id] = { state: e.state, unit: e.attributes.unit ?? null };
  }
  const linked = new Set(parts.map((p) => p.spaceId).filter(Boolean));
  const active = new Set(parts.map((p) => p.id));
  const archivedLinked = new Set(archivedParts.map((p) => p.spaceId).filter(Boolean));
  return {
    terrain,
    relief,
    parts,
    // Une pièce retirée seule se remet seule ; celles d'un bâtiment retiré reviennent avec lui.
    archived: archivedParts.filter((p) => !p.parentId || active.has(p.parentId)).map((p) => ({ id: p.id, name: p.name, kind: p.kind })),
    lines,
    flows,
    rules: rules.map((r) => {
      const e = r.entityId ? byEntity.get(r.entityId) : undefined;
      return { ...r, value: e?.state ?? null, unit: e?.attributes.unit ?? null };
    }),
    heat: {
      options,
      needKwh,
      estimated: terrain.heatNeedKwh === null,
      heatedM2,
      comparison: compareHeatOptions(options, needKwh),
    },
    panes,
    steps,
    plants: plantsBySpace,
    entities: byArea,
    flowReal,
    freeSpaces: spaces.filter((s) => !linked.has(s.id) && !archivedLinked.has(s.id)).map((s) => ({ id: s.id, name: s.name })),
    areas: [...new Set(entities.map((e) => e.area).filter((a): a is string => Boolean(a)))].sort((a, b) => a.localeCompare(b, "fr")),
    listings: listings.map((l) => ({ id: l.id, title: l.title })),
  };
}
