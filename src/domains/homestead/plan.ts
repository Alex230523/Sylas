import { z } from "zod";
import { withTransaction, type Queryable } from "../../lib/db";
import { audit, type Actor } from "../../lib/audit/audit";
import { AppError } from "../../lib/errors";
import { emitEvent } from "../../lib/events/events";
import { createTaskLinkedTo, getTask, type Task } from "../tasks/tasks";
import { createSpace, getSpace, homeContextId, listSpaces, updateSpace, type Space } from "./spaces";
import { defaultLayout, layoutSchema, currentLayout, writeLayout } from "./furniture";
import {
  FURNITURE_HOSTS,
  FURNITURE_STYLE_IDS,
  FURNITURE_STYLES,
  kindDefaults,
  levelName,
  MATERIAL_IDS,
  PANE_IDS,
  PART_KIND_IDS,
  ROOF_IDS,
  SITE_IDS,
  STANDARD_STEPS,
  type FurnitureStyle,
  type PartKind,
  type Site,
} from "./plan-format";
import {
  aboveGroundHeight,
  center,
  flatRelief,
  insideTerrain,
  MAX_RELIEF_CELLS,
  nextLevel,
  reliefFits,
  reliefSize,
  rotateAround,
  type Level,
  type Point,
  type Relief,
} from "./plan-geometry";

/**
 * Plan 3D du Homestead (lot 10, ADR 0037) : le terrain, son relief, les
 * parties posées dessus, les niveaux des bâtiments et la place des fenêtres.
 *
 * Une partie se planifie par l'espace du lot 7 qui lui est relié (état, phase,
 * priorité, budget, dépenses d'Actual, étapes) : rien n'est recopié ici, et
 * enlever une partie l'archive sans toucher à son espace.
 */

// ── Terrain ───────────────────────────────────────────────────────────

export type TerrainSettings = {
  width: number;
  depth: number;
  outline: Point[] | null;
  listingId: string | null;
  latitude: number | null;
  longitude: number | null;
  northDeg: number;
  reliefStep: number;
  heatNeedKwh: number | null;
};

type TerrainRow = {
  width_m: string;
  depth_m: string;
  outline: Point[] | null;
  listing_id: string | null;
  latitude: string | null;
  longitude: string | null;
  north_deg: number;
  relief_step_m: number;
  heat_need_kwh: number | null;
};

const num = (v: string | null) => (v === null ? null : Number(v));

export async function getTerrain(db: Queryable): Promise<TerrainSettings> {
  const r = (
    await db.query<TerrainRow>(
      `SELECT width_m::text, depth_m::text, outline, listing_id, latitude::text, longitude::text, north_deg, relief_step_m, heat_need_kwh
         FROM homestead_plan WHERE id`,
    )
  ).rows[0];
  if (!r) throw new AppError("UNAVAILABLE", "plan du homestead absent (migration 0026 non appliquée)");
  return {
    width: Number(r.width_m),
    depth: Number(r.depth_m),
    outline: r.outline,
    listingId: r.listing_id,
    latitude: num(r.latitude),
    longitude: num(r.longitude),
    northDeg: r.north_deg,
    reliefStep: r.relief_step_m,
    heatNeedKwh: r.heat_need_kwh,
  };
}

const point = z.tuple([z.number().min(-50).max(1050), z.number().min(-50).max(1050)]);

export const terrainSchema = z
  .object({
    width: z.number().min(10).max(1000),
    depth: z.number().min(10).max(1000),
    outline: z.array(point).min(3).max(200).nullable(),
    listingId: z.uuid().nullable(),
    latitude: z.number().min(-90).max(90).nullable(),
    longitude: z.number().min(-180).max(180).nullable(),
    northDeg: z.number().int().min(0).max(359),
    heatNeedKwh: z.number().int().min(0).max(1_000_000).nullable(),
  })
  .partial()
  .refine((p) => Object.keys(p).length > 0, "rien à modifier")
  .refine((p) => (p.latitude === undefined) === (p.longitude === undefined), "latitude et longitude vont ensemble");

/** Redimensionne le relief à la nouvelle taille du terrain : ce qui dépasse est coupé, ce qui manque est plat. */
function fitRelief(relief: Relief, width: number, depth: number, step: number): Relief {
  const { cols, rows } = reliefSize(width, depth, step);
  return Array.from({ length: rows }, (_, r) => Array.from({ length: cols }, (_, c) => relief[r]?.[c] ?? 0));
}

export async function updateTerrain(db: Queryable, input: z.input<typeof terrainSchema>, actor: Actor): Promise<void> {
  const data = terrainSchema.parse(input);
  await withTransaction(db, async (client) => {
    const current = await getTerrain(client);
    const width = data.width ?? current.width;
    const depth = data.depth ?? current.depth;
    const { cols, rows } = reliefSize(width, depth, current.reliefStep);
    if (cols * rows > MAX_RELIEF_CELLS) throw new AppError("INVALID_INPUT", "terrain trop grand pour un relief tous les 2 m");
    if (data.listingId) {
      const listing = await client.query(`SELECT 1 FROM land_listings WHERE item_id = $1`, [data.listingId]);
      if (!listing.rowCount) throw new AppError("NOT_FOUND", "annonce de terrain introuvable");
    }
    const relief = (await client.query<{ relief: Relief | null }>(`SELECT relief FROM homestead_plan WHERE id FOR UPDATE`)).rows[0]!.relief;
    const resized =
      relief && !reliefFits(relief, width, depth, current.reliefStep) ? fitRelief(relief, width, depth, current.reliefStep) : relief;
    await client.query(
      `UPDATE homestead_plan SET
         width_m = $1, depth_m = $2,
         outline = CASE WHEN $3::boolean THEN $4::jsonb ELSE outline END,
         listing_id = CASE WHEN $5::boolean THEN $6::uuid ELSE listing_id END,
         latitude = CASE WHEN $7::boolean THEN $8::numeric ELSE latitude END,
         longitude = CASE WHEN $7::boolean THEN $9::numeric ELSE longitude END,
         north_deg = coalesce($10, north_deg),
         heat_need_kwh = CASE WHEN $11::boolean THEN $12::integer ELSE heat_need_kwh END,
         relief = $13::jsonb, updated_at = now()
       WHERE id`,
      [
        width,
        depth,
        data.outline !== undefined,
        data.outline ? JSON.stringify(data.outline) : null,
        data.listingId !== undefined,
        data.listingId ?? null,
        data.latitude !== undefined,
        data.latitude ?? null,
        data.longitude ?? null,
        data.northDeg ?? null,
        data.heatNeedKwh !== undefined,
        data.heatNeedKwh ?? null,
        resized ? JSON.stringify(resized) : null,
      ],
    );
    await emitEvent(client, { type: "homestead.plan_changed", actor, payload: { what: "terrain" } });
  });
}

/**
 * L'emprise d'une maison du plan : le terrain du Homestead, ou le rectangle de
 * « Chez moi » (lot 12) — sans contours, relief, position ni chauffage.
 */
export async function getSiteTerrain(db: Queryable, site: Site): Promise<TerrainSettings> {
  if (site === "homestead") return getTerrain(db);
  const r = (await db.query<{ width_m: string; depth_m: string }>(`SELECT width_m::text, depth_m::text FROM home_plan WHERE id`)).rows[0];
  if (!r) throw new AppError("UNAVAILABLE", "plan de « Chez moi » absent (migration 0028 non appliquée)");
  return {
    width: Number(r.width_m),
    depth: Number(r.depth_m),
    outline: null,
    listingId: null,
    latitude: null,
    longitude: null,
    northDeg: 0,
    reliefStep: 2,
    heatNeedKwh: null,
  };
}

export const homeTerrainSchema = z.object({ width: z.number().min(4).max(200), depth: z.number().min(4).max(200) });

/** Taille de « Chez moi » (le logement d'aujourd'hui). */
export async function updateHomeTerrain(db: Queryable, input: z.input<typeof homeTerrainSchema>, actor: Actor): Promise<void> {
  const data = homeTerrainSchema.parse(input);
  await withTransaction(db, async (client) => {
    await client.query(`UPDATE home_plan SET width_m = $1, depth_m = $2, updated_at = now() WHERE id`, [data.width, data.depth]);
    await emitEvent(client, { type: "homestead.plan_changed", actor, payload: { what: "home" } });
  });
}

export async function getRelief(db: Queryable): Promise<Relief | null> {
  return (await db.query<{ relief: Relief | null }>(`SELECT relief FROM homestead_plan WHERE id`)).rows[0]?.relief ?? null;
}

const reliefSchema = z
  .array(z.array(z.number().int().min(-5000).max(5000)).min(1).max(1001))
  .min(1)
  .max(1001);

/** Enregistre le relief modelé (centimètres) ; un relief tout plat s'enregistre comme « pas de relief ». */
export async function saveRelief(db: Queryable, input: unknown, actor: Actor): Promise<void> {
  const relief = reliefSchema.parse(input);
  await withTransaction(db, async (client) => {
    const t = await getTerrain(client);
    if (!reliefFits(relief, t.width, t.depth, t.reliefStep)) {
      const { cols, rows } = reliefSize(t.width, t.depth, t.reliefStep);
      throw new AppError("INVALID_INPUT", `relief attendu : ${rows} rangées de ${cols} points`);
    }
    const flat = relief.every((row) => row.every((v) => v === 0));
    await client.query(`UPDATE homestead_plan SET relief = $1, updated_at = now() WHERE id`, [flat ? null : JSON.stringify(relief)]);
    await emitEvent(client, { type: "homestead.plan_changed", actor, payload: { what: "relief" } });
  });
}

// ── Parties ───────────────────────────────────────────────────────────

export type SpaceSummary = Pick<Space, "status" | "phase" | "priority" | "budgetCents" | "spentCents" | "elementsCostCents" | "zones">;

export type PlanPart = {
  id: string;
  /** La maison (lot 12) : le Homestead, ou « Chez moi ». */
  site: Site;
  kind: PartKind;
  name: string;
  spaceId: string | null;
  parentId: string | null;
  level: number;
  x: number;
  y: number;
  w: number;
  d: number;
  h: number;
  rotation: number;
  roof: (typeof ROOF_IDS)[number];
  material: (typeof MATERIAL_IDS)[number];
  arches: number;
  haArea: string | null;
  notes: string | null;
  archived: boolean;
  /** Niveaux d'un bâtiment (vide pour les autres parties). */
  levels: Level[];
  space: SpaceSummary | null;
  /** Lot 12B : forme d'un meuble, et l'objet de l'inventaire qu'il est (la commode Louis XV). */
  furnitureStyle: FurnitureStyle | null;
  objectId: string | null;
  objectName: string | null;
};

type PartRow = {
  id: string;
  site: Site;
  kind: PartKind;
  name: string;
  space_id: string | null;
  parent_id: string | null;
  level: number;
  x: string;
  y: string;
  w: string;
  d: string;
  h: string;
  rotation: number;
  roof: PlanPart["roof"];
  material: PlanPart["material"];
  arches: number;
  ha_area: string | null;
  notes: string | null;
  archived_at: Date | null;
  furniture_style: FurnitureStyle | null;
  object_id: string | null;
  object_name: string | null;
};

const PART_SELECT = `SELECT id, site, kind, name, space_id, parent_id, level, x::text, y::text, w::text, d::text, h::text, rotation, roof, material,
  arches, ha_area, notes, archived_at, furniture_style, object_id,
  (SELECT oi.title FROM items oi WHERE oi.id = homestead_parts.object_id AND oi.archived_at IS NULL) AS object_name FROM homestead_parts`;

async function levelsOf(db: Queryable, partIds: string[]): Promise<Map<string, Level[]>> {
  const map = new Map<string, Level[]>();
  if (!partIds.length) return map;
  const rows = (
    await db.query<{ part_id: string; level: number; name: string; height_m: string }>(
      `SELECT part_id, level, name, height_m::text FROM homestead_levels WHERE part_id = ANY($1::uuid[]) ORDER BY level DESC`,
      [partIds],
    )
  ).rows;
  for (const r of rows) {
    const list = map.get(r.part_id) ?? [];
    list.push({ level: r.level, name: r.name, heightM: Number(r.height_m) });
    map.set(r.part_id, list);
  }
  return map;
}

function toPart(r: PartRow, levels: Level[], spaces: Map<string, Space>): PlanPart {
  const space = r.space_id ? spaces.get(r.space_id) : undefined;
  return {
    id: r.id,
    site: r.site,
    kind: r.kind,
    name: r.name,
    spaceId: space ? r.space_id : null,
    parentId: r.parent_id,
    level: r.level,
    x: Number(r.x),
    y: Number(r.y),
    w: Number(r.w),
    d: Number(r.d),
    h: Number(r.h),
    rotation: r.rotation,
    roof: r.roof,
    material: r.material,
    arches: r.arches,
    haArea: r.ha_area,
    notes: r.notes,
    archived: r.archived_at !== null,
    levels,
    furnitureStyle: r.furniture_style,
    objectId: r.object_name === null ? null : r.object_id,
    objectName: r.object_name,
    space: space
      ? {
          status: space.status,
          phase: space.phase,
          priority: space.priority,
          budgetCents: space.budgetCents,
          spentCents: space.spentCents,
          elementsCostCents: space.elementsCostCents,
          zones: space.zones,
        }
      : null,
  };
}

export async function listParts(db: Queryable, options: { archived?: boolean; site?: Site } = {}): Promise<PlanPart[]> {
  const rows = (
    await db.query<PartRow>(
      `${PART_SELECT} WHERE ${options.archived ? "archived_at IS NOT NULL" : "archived_at IS NULL"} AND site = $1
        ORDER BY parent_id NULLS FIRST, created_at, id`,
      [options.site ?? "homestead"],
    )
  ).rows;
  const levels = await levelsOf(
    db,
    rows.filter((r) => r.kind === "building").map((r) => r.id),
  );
  const spaces = new Map((await listSpaces(db)).map((s) => [s.id, s]));
  return rows.map((r) => toPart(r, levels.get(r.id) ?? [], spaces));
}

export async function getPart(db: Queryable, id: string): Promise<PlanPart | null> {
  if (!z.uuid().safeParse(id).success) return null;
  const row = (await db.query<PartRow>(`${PART_SELECT} WHERE id = $1`, [id])).rows[0];
  if (!row) return null;
  const levels = row.kind === "building" ? ((await levelsOf(db, [row.id])).get(row.id) ?? []) : [];
  const space = row.space_id ? await getSpace(db, row.space_id) : null;
  return toPart(row, levels, new Map(space ? [[space.id, space]] : []));
}

const dims = {
  x: z.number().min(-50).max(1050),
  y: z.number().min(-50).max(1050),
  w: z.number().min(0.2).max(300),
  d: z.number().min(0.2).max(300),
  h: z.number().min(0.05).max(40),
  rotation: z.number().int().min(0).max(359),
};

export const partInputSchema = z.object({
  site: z.enum(SITE_IDS).default("homestead"),
  kind: z.enum(PART_KIND_IDS),
  name: z.string().trim().min(1).max(120),
  ...dims,
  w: dims.w.optional(),
  d: dims.d.optional(),
  h: dims.h.optional(),
  rotation: dims.rotation.default(0),
  roof: z.enum(ROOF_IDS).optional(),
  material: z.enum(MATERIAL_IDS).optional(),
  arches: z.number().int().min(0).max(16).optional(),
  parentId: z.uuid().nullish(),
  level: z.number().int().min(-3).max(6).default(0),
  haArea: z.string().trim().min(1).max(100).nullish(),
  notes: z.string().trim().max(2000).nullish(),
  /** Relier à un espace existant du lot 7 plutôt que d'en créer un. */
  spaceId: z.uuid().nullish(),
  /** Planifier la partie (créer son espace) ; par défaut selon sa sorte. */
  plan: z.boolean().optional(),
  phase: z.number().int().min(1).max(9).default(1),
  /** Créer les étapes types (recherche, plan, devis, permis, travaux, finitions). */
  steps: z.boolean().default(false),
  /** Découpe d'un meuble (lot 12) ; par défaut, d'après sa taille. */
  layout: layoutSchema.optional(),
  /** Forme d'un meuble (lot 12B) ; par défaut, une bibliothèque. */
  furnitureStyle: z.enum(FURNITURE_STYLE_IDS).optional(),
  /** Le meuble est cet objet de l'inventaire (lot 12B). */
  objectId: z.uuid().nullish(),
});

export const partPatchSchema = z
  .object({
    name: z.string().trim().min(1).max(120),
    ...dims,
    roof: z.enum(ROOF_IDS),
    material: z.enum(MATERIAL_IDS),
    arches: z.number().int().min(0).max(16),
    level: z.number().int().min(-3).max(6),
    haArea: z.string().trim().min(1).max(100).nullable(),
    notes: z.string().trim().max(2000).nullable(),
    spaceId: z.uuid().nullable(),
    furnitureStyle: z.enum(FURNITURE_STYLE_IDS),
    objectId: z.uuid().nullable(),
  })
  .partial()
  .refine((p) => Object.keys(p).length > 0, "rien à modifier");

async function assertOnTerrain(
  db: Queryable,
  box: { x: number; y: number; w: number; d: number; rotation: number },
  site: Site,
): Promise<void> {
  const t = await getSiteTerrain(db, site);
  if (!insideTerrain(box, { width: t.width, depth: t.depth, outline: t.outline })) {
    throw new AppError("INVALID_INPUT", "la partie dépasse du terrain");
  }
}

async function assertSpaceFree(db: Queryable, spaceId: string, partId: string | null): Promise<void> {
  if (!(await getSpace(db, spaceId))) throw new AppError("NOT_FOUND", "espace introuvable");
  const used = await db.query(`SELECT 1 FROM homestead_parts WHERE space_id = $1 AND id IS DISTINCT FROM $2`, [spaceId, partId]);
  if (used.rowCount) throw new AppError("CONFLICT", "cet espace est déjà relié à une autre partie");
}

async function lockBuilding(db: Queryable, id: string): Promise<PartRow> {
  const row = (await db.query<PartRow>(`${PART_SELECT} WHERE id = $1 AND archived_at IS NULL FOR UPDATE`, [id])).rows[0];
  if (!row || row.kind !== "building") throw new AppError("NOT_FOUND", "bâtiment introuvable");
  return row;
}

/** Hauteur hors sol d'un bâtiment, recalculée depuis ses niveaux. */
async function syncBuildingHeight(db: Queryable, buildingId: string): Promise<void> {
  const levels = (await levelsOf(db, [buildingId])).get(buildingId) ?? [];
  const h = Math.max(0.05, aboveGroundHeight(levels));
  await db.query(`UPDATE homestead_parts SET h = $2, updated_at = now() WHERE id = $1`, [buildingId, h]);
}

/**
 * Relie un meuble à l'objet de l'inventaire qu'il est (lot 12B). Un objet est
 * un meuble au plus par maison (chez moi aujourd'hui, au Homestead demain : le
 * déménagement les relie) ; devenu meuble, il quitte les étagères où il était posé.
 */
async function linkFurnitureObject(db: Queryable, partId: string, objectId: string | null): Promise<void> {
  if (objectId) {
    const found = await db.query(
      `SELECT 1 FROM inventory_objects o JOIN items i ON i.id = o.item_id WHERE o.item_id = $1 AND i.archived_at IS NULL`,
      [objectId],
    );
    if (!found.rowCount) throw new AppError("NOT_FOUND", "objet introuvable dans l'inventaire");
    const taken = await db.query(
      `SELECT 1 FROM homestead_parts WHERE object_id = $1 AND id <> $2 AND site = (SELECT site FROM homestead_parts WHERE id = $2)`,
      [objectId, partId],
    );
    if (taken.rowCount) throw new AppError("CONFLICT", "cet objet est déjà un autre meuble de cette maison");
    const left = (
      await db.query<{ shelf_id: string; site: Site }>(`DELETE FROM placements WHERE item_id = $1 RETURNING shelf_id, site`, [objectId])
    ).rows;
    // Les voisins se resserrent, comme quand on retire un objet à la main.
    for (const l of left)
      await db.query(
        `UPDATE placements p SET position = o.rank - 1
           FROM (SELECT item_id, row_number() OVER (ORDER BY position, placed_at) AS rank FROM placements WHERE shelf_id = $1 AND site = $2) o
          WHERE p.item_id = o.item_id AND p.site = $2`,
        [l.shelf_id, l.site],
      );
  }
  await db.query(`UPDATE homestead_parts SET object_id = $2 WHERE id = $1`, [partId, objectId]);
}

export async function createPart(db: Queryable, input: z.input<typeof partInputSchema>, actor: Actor): Promise<string> {
  const data = partInputSchema.parse(input);
  const style = data.kind === "furniture" ? FURNITURE_STYLES[data.furnitureStyle ?? "bookcase"] : null;
  // Un meuble prend les mesures de départ de sa forme (une table n'a pas celles d'une bibliothèque).
  const defaults = style ? { ...kindDefaults(data.kind), w: style.w, d: style.d, h: style.h } : kindDefaults(data.kind);
  const box = { x: data.x, y: data.y, w: data.w ?? defaults.w, d: data.d ?? defaults.d, rotation: data.rotation };
  return withTransaction(db, async (client) => {
    await assertOnTerrain(client, box, data.site);
    let level = 0;
    if (data.kind === "room") {
      if (!data.parentId) throw new AppError("INVALID_INPUT", "une pièce appartient à un bâtiment");
      const building = await lockBuilding(client, data.parentId);
      if (building.site !== data.site) throw new AppError("INVALID_INPUT", "la pièce et son bâtiment sont dans la même maison");
      const levels = (await levelsOf(client, [data.parentId])).get(data.parentId) ?? [];
      if (!levels.some((l) => l.level === data.level)) throw new AppError("INVALID_INPUT", "ce niveau n'existe pas dans le bâtiment");
      level = data.level;
    } else if (data.kind === "furniture") {
      if (!data.parentId) throw new AppError("INVALID_INPUT", "un meuble se pose dans une pièce");
      const host = (await client.query<PartRow>(`${PART_SELECT} WHERE id = $1 AND archived_at IS NULL FOR UPDATE`, [data.parentId]))
        .rows[0];
      if (!host || !FURNITURE_HOSTS.includes(host.kind)) throw new AppError("NOT_FOUND", "pièce introuvable pour ce meuble");
      if (host.site !== data.site) throw new AppError("INVALID_INPUT", "le meuble et sa pièce sont dans la même maison");
      level = host.level;
    } else if (data.parentId) {
      throw new AppError("INVALID_INPUT", "seuls une pièce et un meuble ont un parent");
    }
    if (data.kind !== "furniture" && (data.furnitureStyle || data.objectId))
      throw new AppError("INVALID_INPUT", "seul un meuble a une forme ou un objet de l'inventaire");
    if (data.site === "home" && (data.spaceId || data.plan || data.steps)) {
      throw new AppError("INVALID_INPUT", "« Chez moi » ne se planifie pas (pas d'espace, de budget ni d'étapes)");
    }
    let spaceId = data.spaceId ?? null;
    if (spaceId) await assertSpaceFree(client, spaceId, null);
    else if (data.site === "homestead" && (data.plan ?? defaults.plan)) {
      spaceId = await createSpace(client, { name: data.name, zones: [...defaults.zones], phase: data.phase }, actor);
    }
    const id = (
      await client.query<{ id: string }>(
        `INSERT INTO homestead_parts (kind, name, space_id, parent_id, level, x, y, w, d, h, rotation, roof, material, arches, ha_area, notes, site)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17) RETURNING id`,
        [
          data.kind,
          data.name,
          spaceId,
          data.parentId ?? null,
          level,
          box.x,
          box.y,
          box.w,
          box.d,
          data.h ?? defaults.h,
          box.rotation,
          data.roof ?? defaults.roof,
          data.material ?? defaults.material,
          data.arches ?? defaults.arches ?? 0,
          data.haArea ?? null,
          data.notes || null,
          data.site,
        ],
      )
    ).rows[0]!.id;
    if (data.kind === "furniture") {
      const furniture = { w: box.w, d: box.d, h: data.h ?? defaults.h };
      const styleId = data.furnitureStyle ?? "bookcase";
      await client.query(`UPDATE homestead_parts SET furniture_style = $2 WHERE id = $1`, [id, styleId]);
      await writeLayout(client, id, furniture, data.layout ?? defaultLayout(furniture, styleId));
      if (data.objectId) await linkFurnitureObject(client, id, data.objectId);
    }
    if (data.kind === "building") {
      await client.query(`INSERT INTO homestead_levels (part_id, level, name, height_m) VALUES ($1, 0, $2, $3)`, [
        id,
        levelName(0),
        Math.min(8, Math.max(1.8, data.h ?? defaults.h)),
      ]);
      await syncBuildingHeight(client, id);
    }
    if (spaceId && data.steps) await addStandardSteps(client, spaceId, data.name, actor);
    await emitEvent(client, { type: "homestead.part_changed", actor, payload: { action: "created", kind: data.kind, site: data.site } });
    return id;
  });
}

/** Les étapes types d'une partie planifiée : une tâche par étape, reliée à son espace (pas deux fois la même). */
export async function addStandardSteps(db: Queryable, spaceId: string, partName: string, actor: Actor): Promise<number> {
  return withTransaction(db, async (client) => {
    const existing = new Set((await spaceSteps(client, spaceId)).map((t) => t.title));
    const contextId = await homeContextId(client);
    let created = 0;
    for (const step of STANDARD_STEPS) {
      const title = `${step} — ${partName}`.slice(0, 500);
      if (existing.has(title)) continue;
      await createTaskLinkedTo(client, { title, contextId, importance: 2 }, { itemId: spaceId, relation: "prepares" }, actor);
      created++;
    }
    return created;
  });
}

/** Les étapes (tâches) qui préparent un espace, faites comprises. */
export async function spaceSteps(db: Queryable, spaceId: string): Promise<Task[]> {
  const ids = (
    await db.query<{ id: string }>(
      `SELECT l.from_item_id AS id FROM item_links l JOIN items i ON i.id = l.from_item_id
        WHERE l.to_item_id = $1 AND l.relation = 'prepares' AND i.kind = 'task' AND i.archived_at IS NULL
        ORDER BY i.created_at, i.id`,
      [spaceId],
    )
  ).rows;
  const tasks: Task[] = [];
  for (const { id } of ids) {
    const task = await getTask(db, id);
    if (task) tasks.push(task);
  }
  return tasks;
}

export async function updatePart(db: Queryable, id: string, patch: z.input<typeof partPatchSchema>, actor: Actor): Promise<void> {
  const data = partPatchSchema.parse(patch);
  await withTransaction(db, async (client) => {
    const row = (await client.query<PartRow>(`${PART_SELECT} WHERE id = $1 AND archived_at IS NULL FOR UPDATE`, [id])).rows[0];
    if (!row) throw new AppError("NOT_FOUND", "partie introuvable");
    const box = {
      x: data.x ?? Number(row.x),
      y: data.y ?? Number(row.y),
      w: data.w ?? Number(row.w),
      d: data.d ?? Number(row.d),
      rotation: data.rotation ?? row.rotation,
    };
    if (data.x !== undefined || data.y !== undefined || data.w !== undefined || data.d !== undefined || data.rotation !== undefined) {
      await assertOnTerrain(client, box, row.site);
    }
    if (row.site === "home" && data.spaceId) throw new AppError("INVALID_INPUT", "« Chez moi » ne se planifie pas");
    if (data.level !== undefined && data.level !== row.level) {
      if (row.kind !== "room" || !row.parent_id) throw new AppError("INVALID_INPUT", "seule une pièce change de niveau");
      const levels = (await levelsOf(client, [row.parent_id])).get(row.parent_id) ?? [];
      if (!levels.some((l) => l.level === data.level)) throw new AppError("INVALID_INPUT", "ce niveau n'existe pas dans le bâtiment");
    }
    if (data.h !== undefined && row.kind === "building")
      throw new AppError("INVALID_INPUT", "la hauteur d'un bâtiment vient de ses niveaux");
    if (data.spaceId) await assertSpaceFree(client, data.spaceId, id);
    if (row.kind !== "furniture" && (data.furnitureStyle !== undefined || data.objectId !== undefined))
      throw new AppError("INVALID_INPUT", "seul un meuble a une forme ou un objet de l'inventaire");
    if (data.furnitureStyle !== undefined)
      await client.query(`UPDATE homestead_parts SET furniture_style = $2 WHERE id = $1`, [id, data.furnitureStyle]);
    if (data.objectId !== undefined) await linkFurnitureObject(client, id, data.objectId);
    // Déplacer un bâtiment déplace ses pièces et leurs meubles ; déplacer une pièce, ses meubles.
    if (row.kind !== "furniture" && (data.x !== undefined || data.y !== undefined)) {
      const dx = box.x - Number(row.x);
      const dy = box.y - Number(row.y);
      if (dx || dy)
        await client.query(
          `UPDATE homestead_parts SET x = x + $2, y = y + $3, updated_at = now()
            WHERE parent_id = $1 OR parent_id IN (SELECT c.id FROM homestead_parts c WHERE c.parent_id = $1)`,
          [id, dx, dy],
        );
    }
    // Tourner un bâtiment fait tourner ses pièces et leurs meubles autour de son centre ; tourner une pièce, ses meubles.
    const turn = box.rotation - row.rotation;
    if (row.kind !== "furniture" && turn) {
      const children = await client.query<{ id: string; x: string; y: string; w: string; d: string; rotation: number }>(
        `SELECT id, x::text, y::text, w::text, d::text, rotation FROM homestead_parts
          WHERE parent_id = $1 OR parent_id IN (SELECT c.id FROM homestead_parts c WHERE c.parent_id = $1)
          FOR UPDATE`,
        [id],
      );
      for (const child of children.rows) {
        const turned = rotateAround(
          { x: Number(child.x), y: Number(child.y), w: Number(child.w), d: Number(child.d), rotation: child.rotation },
          center(box),
          turn,
        );
        await client.query(`UPDATE homestead_parts SET x = $2, y = $3, rotation = $4, updated_at = now() WHERE id = $1`, [
          child.id,
          turned.x,
          turned.y,
          turned.rotation,
        ]);
      }
    }
    // Une pièce qui change de niveau emporte ses meubles.
    if (data.level !== undefined && data.level !== row.level)
      await client.query(`UPDATE homestead_parts SET level = $2 WHERE parent_id = $1 AND kind = 'furniture'`, [id, data.level]);
    await client.query(
      `UPDATE homestead_parts SET
         name = coalesce($2, name), x = $3, y = $4, w = $5, d = $6, h = coalesce($7, h), rotation = $8,
         roof = coalesce($9, roof), material = coalesce($10, material), arches = coalesce($11, arches),
         level = coalesce($12, level),
         ha_area = CASE WHEN $13::boolean THEN $14 ELSE ha_area END,
         notes = CASE WHEN $15::boolean THEN $16 ELSE notes END,
         space_id = CASE WHEN $17::boolean THEN $18::uuid ELSE space_id END,
         updated_at = now()
       WHERE id = $1`,
      [
        id,
        data.name ?? null,
        box.x,
        box.y,
        box.w,
        box.d,
        data.h ?? null,
        box.rotation,
        data.roof ?? null,
        data.material ?? null,
        data.arches ?? null,
        data.level ?? null,
        data.haArea !== undefined,
        data.haArea ?? null,
        data.notes !== undefined,
        data.notes || null,
        data.spaceId !== undefined,
        data.spaceId ?? null,
      ],
    );
    // Un meuble redimensionné garde sa découpe ; ses étagères prennent les nouvelles mesures.
    // Lot 12B : une nouvelle forme reprend la découpe proposée pour elle (une table n'a que son dessus).
    const restyled = data.furnitureStyle !== undefined && data.furnitureStyle !== row.furniture_style;
    if (row.kind === "furniture" && (restyled || data.w !== undefined || data.d !== undefined || data.h !== undefined)) {
      const dims = { w: box.w, d: box.d, h: data.h ?? Number(row.h) };
      const style = data.furnitureStyle ?? row.furniture_style ?? "bookcase";
      await writeLayout(client, id, dims, (restyled ? null : await currentLayout(client, id)) ?? defaultLayout(dims, style), {
        resetHeights: restyled,
      });
    }
    // Le nom d'une partie planifiée est celui de son espace : les deux restent d'accord.
    const spaceId = data.spaceId !== undefined ? data.spaceId : row.space_id;
    if (data.name && spaceId && (await getSpace(client, spaceId))) await updateSpace(client, spaceId, { name: data.name }, actor);
    await emitEvent(client, { type: "homestead.part_changed", actor, payload: { action: "updated", kind: row.kind, site: row.site } });
  });
}

/** Enlever une partie : elle est archivée avec ses pièces ; son espace (étapes, budget, dépenses) reste. */
export async function archivePart(db: Queryable, id: string, actor: Actor): Promise<void> {
  await withTransaction(db, async (client) => {
    const row = (
      await client.query<{ kind: PartKind; site: Site }>(
        `SELECT kind, site FROM homestead_parts WHERE id = $1 AND archived_at IS NULL FOR UPDATE`,
        [id],
      )
    ).rows[0];
    if (!row) throw new AppError("NOT_FOUND", "partie introuvable");
    // Avec ses pièces et leurs meubles ; les livres gardent leur place, retrouvée si on remet la partie.
    await client.query(
      `UPDATE homestead_parts SET archived_at = now()
        WHERE (id = $1 OR parent_id = $1 OR parent_id IN (SELECT c.id FROM homestead_parts c WHERE c.parent_id = $1)) AND archived_at IS NULL`,
      [id],
    );
    await audit(client, { actor, action: "homestead.part_removed", target: id, details: { kind: row.kind } });
    await emitEvent(client, { type: "homestead.part_changed", actor, payload: { action: "archived", kind: row.kind, site: row.site } });
  });
}

export async function restorePart(db: Queryable, id: string, actor: Actor): Promise<void> {
  await withTransaction(db, async (client) => {
    const row = (
      await client.query<{ kind: PartKind; parent_id: string | null; site: Site }>(
        `SELECT kind, parent_id, site FROM homestead_parts WHERE id = $1 AND archived_at IS NOT NULL FOR UPDATE`,
        [id],
      )
    ).rows[0];
    if (!row) throw new AppError("NOT_FOUND", "partie archivée introuvable");
    if (row.parent_id) {
      const parent = await client.query(`SELECT 1 FROM homestead_parts WHERE id = $1 AND archived_at IS NULL`, [row.parent_id]);
      if (!parent.rowCount)
        throw new AppError(
          "CONFLICT",
          row.kind === "furniture" ? "remets d'abord la pièce de ce meuble" : "remets d'abord le bâtiment de cette pièce",
        );
    }
    await client.query(
      `UPDATE homestead_parts SET archived_at = NULL, updated_at = now()
        WHERE id = $1 OR parent_id = $1 OR parent_id IN (SELECT c.id FROM homestead_parts c WHERE c.parent_id = $1)`,
      [id],
    );
    await emitEvent(client, { type: "homestead.part_changed", actor, payload: { action: "restored", kind: row.kind, site: row.site } });
  });
}

// ── Niveaux ───────────────────────────────────────────────────────────

export async function addLevel(db: Queryable, buildingId: string, direction: "up" | "down", actor: Actor): Promise<number> {
  return withTransaction(db, async (client) => {
    await lockBuilding(client, buildingId);
    const levels = (await levelsOf(client, [buildingId])).get(buildingId) ?? [];
    const level = nextLevel(levels, direction);
    if (level === null) throw new AppError("INVALID_INPUT", direction === "up" ? "six étages au plus" : "trois sous-sols au plus");
    await client.query(`INSERT INTO homestead_levels (part_id, level, name, height_m) VALUES ($1, $2, $3, $4)`, [
      buildingId,
      level,
      levelName(level),
      level < 0 ? 2.4 : 2.8,
    ]);
    await syncBuildingHeight(client, buildingId);
    await emitEvent(client, { type: "homestead.part_changed", actor, payload: { action: "level_added", kind: "building" } });
    return level;
  });
}

export const levelPatchSchema = z
  .object({ name: z.string().trim().min(1).max(60), heightM: z.number().min(1.8).max(8) })
  .partial()
  .refine((p) => Object.keys(p).length > 0, "rien à modifier");

export async function updateLevel(
  db: Queryable,
  buildingId: string,
  level: number,
  patch: z.input<typeof levelPatchSchema>,
  actor: Actor,
): Promise<void> {
  const data = levelPatchSchema.parse(patch);
  await withTransaction(db, async (client) => {
    await lockBuilding(client, buildingId);
    const res = await client.query(
      `UPDATE homestead_levels SET name = coalesce($3, name), height_m = coalesce($4, height_m) WHERE part_id = $1 AND level = $2`,
      [buildingId, level, data.name ?? null, data.heightM ?? null],
    );
    if (!res.rowCount) throw new AppError("NOT_FOUND", "niveau introuvable");
    await syncBuildingHeight(client, buildingId);
    await emitEvent(client, { type: "homestead.part_changed", actor, payload: { action: "updated", kind: "building" } });
  });
}

export async function removeLevel(db: Queryable, buildingId: string, level: number, actor: Actor): Promise<void> {
  await withTransaction(db, async (client) => {
    await lockBuilding(client, buildingId);
    if (level === 0) throw new AppError("INVALID_INPUT", "le rez-de-chaussée ne s'enlève pas");
    const rooms = await client.query(`SELECT 1 FROM homestead_parts WHERE parent_id = $1 AND level = $2 AND archived_at IS NULL`, [
      buildingId,
      level,
    ]);
    if (rooms.rowCount) throw new AppError("CONFLICT", "enlève d'abord les pièces de ce niveau");
    const levels = (await levelsOf(client, [buildingId])).get(buildingId) ?? [];
    // Pas de trou : on enlève le dernier étage ou le sous-sol le plus profond.
    const extreme = level > 0 ? Math.max(...levels.map((l) => l.level)) : Math.min(...levels.map((l) => l.level));
    if (level !== extreme)
      throw new AppError("INVALID_INPUT", level > 0 ? "enlève d'abord l'étage du dessus" : "enlève d'abord le sous-sol du dessous");
    await client.query(`DELETE FROM homestead_levels WHERE part_id = $1 AND level = $2`, [buildingId, level]);
    await syncBuildingHeight(client, buildingId);
    await emitEvent(client, { type: "homestead.part_changed", actor, payload: { action: "level_removed", kind: "building" } });
  });
}

// ── Fenêtres flottantes ───────────────────────────────────────────────

export type PanePosition = { pane: (typeof PANE_IDS)[number]; x: number; y: number; hidden: boolean };

export const panesSchema = z
  .array(
    z.object({
      pane: z.enum(PANE_IDS),
      x: z.number().int().min(-2000).max(6000),
      y: z.number().int().min(-2000).max(6000),
      hidden: z.boolean().default(false),
    }),
  )
  .min(1)
  .max(PANE_IDS.length);

/** Retient où Alex a posé les fenêtres d'une partie (rien d'autre : pas d'événement pour un déplacement). */
export async function savePanes(db: Queryable, partId: string, input: z.input<typeof panesSchema>): Promise<void> {
  const panes = panesSchema.parse(input);
  await withTransaction(db, async (client) => {
    const exists = await client.query(`SELECT 1 FROM homestead_parts WHERE id = $1 AND archived_at IS NULL`, [partId]);
    if (!exists.rowCount) throw new AppError("NOT_FOUND", "partie introuvable");
    for (const p of panes) {
      await client.query(
        `INSERT INTO homestead_windows (part_id, pane, x, y, hidden) VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (part_id, pane) DO UPDATE SET x = EXCLUDED.x, y = EXCLUDED.y, hidden = EXCLUDED.hidden`,
        [partId, p.pane, p.x, p.y, p.hidden],
      );
    }
  });
}

export async function resetPanes(db: Queryable, partId: string): Promise<void> {
  await db.query(`DELETE FROM homestead_windows WHERE part_id = $1`, [partId]);
}

export async function panePositions(db: Queryable): Promise<Record<string, PanePosition[]>> {
  const rows = (
    await db.query<{ part_id: string; pane: PanePosition["pane"]; x: number; y: number; hidden: boolean }>(
      `SELECT w.part_id, w.pane, w.x, w.y, w.hidden FROM homestead_windows w JOIN homestead_parts p ON p.id = w.part_id WHERE p.archived_at IS NULL`,
    )
  ).rows;
  const out: Record<string, PanePosition[]> = {};
  for (const r of rows) (out[r.part_id] ??= []).push({ pane: r.pane, x: r.x, y: r.y, hidden: r.hidden });
  return out;
}

export { flatRelief };
