import { z } from "zod";
import { withTransaction, type Queryable } from "../../lib/db";
import type { Actor } from "../../lib/audit/audit";
import { AppError } from "../../lib/errors";
import { emitEvent } from "../../lib/events/events";
import {
  FLOW_DIRECTION_IDS,
  HEAT_KIND_IDS,
  HEAT_KINDS,
  LINE_KIND_IDS,
  LINE_KINDS,
  NETWORK_IDS,
  type FlowDirection,
  type HeatKind,
  type LineKind,
  type Network,
} from "./plan-format";

export { HEAT_KIND_IDS, HEAT_KINDS, type HeatKind };
import type { Point } from "./plan-geometry";

/**
 * Réseaux du plan 3D (lot 10, ADR 0037) : les lignes (rigoles, tuyaux,
 * câbles, conduits), les flux estimés de chaque partie et les options de
 * chauffage à comparer.
 */

// ── Lignes ────────────────────────────────────────────────────────────

export type PlanLine = {
  id: string;
  network: Network;
  kind: LineKind;
  name: string | null;
  points: Point[];
  fromPart: string | null;
  toPart: string | null;
};

const point = z.tuple([z.number().min(-50).max(1050), z.number().min(-50).max(1050)]);

export const lineInputSchema = z.object({
  kind: z.enum(LINE_KIND_IDS),
  name: z.string().trim().min(1).max(120).nullish(),
  points: z.array(point).min(2).max(200),
  fromPart: z.uuid().nullish(),
  toPart: z.uuid().nullish(),
});
export const linePatchSchema = z
  .object({
    kind: z.enum(LINE_KIND_IDS),
    name: z.string().trim().min(1).max(120).nullable(),
    points: z.array(point).min(2).max(200),
    fromPart: z.uuid().nullable(),
    toPart: z.uuid().nullable(),
  })
  .partial()
  .refine((p) => Object.keys(p).length > 0, "rien à modifier");

type LineRow = {
  id: string;
  network: Network;
  kind: LineKind;
  name: string | null;
  points: Point[];
  from_part: string | null;
  to_part: string | null;
};

const toLine = (r: LineRow): PlanLine => ({
  id: r.id,
  network: r.network,
  kind: r.kind,
  name: r.name,
  points: r.points,
  fromPart: r.from_part,
  toPart: r.to_part,
});

export async function listLines(db: Queryable): Promise<PlanLine[]> {
  return (
    await db.query<LineRow>(
      `SELECT id, network, kind, name, points, from_part, to_part FROM homestead_lines WHERE archived_at IS NULL ORDER BY created_at, id`,
    )
  ).rows.map(toLine);
}

async function assertParts(db: Queryable, ids: (string | null | undefined)[]): Promise<void> {
  for (const id of ids) {
    if (!id) continue;
    // Les réseaux sont ceux du Homestead : une partie de « Chez moi » (lot 12) n'en a pas.
    const ok = await db.query(`SELECT 1 FROM homestead_parts WHERE id = $1 AND archived_at IS NULL AND site = 'homestead'`, [id]);
    if (!ok.rowCount) throw new AppError("NOT_FOUND", "partie introuvable");
  }
}

export async function createLine(db: Queryable, input: z.input<typeof lineInputSchema>, actor: Actor): Promise<string> {
  const data = lineInputSchema.parse(input);
  const network = LINE_KINDS[data.kind].network;
  return withTransaction(db, async (client) => {
    await assertParts(client, [data.fromPart, data.toPart]);
    const id = (
      await client.query<{ id: string }>(
        `INSERT INTO homestead_lines (network, kind, name, points, from_part, to_part) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
        [network, data.kind, data.name ?? null, JSON.stringify(data.points), data.fromPart ?? null, data.toPart ?? null],
      )
    ).rows[0]!.id;
    await emitEvent(client, { type: "homestead.line_changed", actor, payload: { action: "created", network } });
    return id;
  });
}

export async function updateLine(db: Queryable, id: string, patch: z.input<typeof linePatchSchema>, actor: Actor): Promise<void> {
  const data = linePatchSchema.parse(patch);
  await withTransaction(db, async (client) => {
    const row = (
      await client.query<LineRow>(`SELECT network, kind FROM homestead_lines WHERE id = $1 AND archived_at IS NULL FOR UPDATE`, [id])
    ).rows[0];
    if (!row) throw new AppError("NOT_FOUND", "ligne introuvable");
    const kind = data.kind ?? row.kind;
    if (LINE_KINDS[kind].network !== row.network) throw new AppError("INVALID_INPUT", "une ligne ne change pas de réseau");
    await assertParts(client, [data.fromPart, data.toPart]);
    await client.query(
      `UPDATE homestead_lines SET kind = $2,
         name = CASE WHEN $3::boolean THEN $4 ELSE name END,
         points = coalesce($5::jsonb, points),
         from_part = CASE WHEN $6::boolean THEN $7::uuid ELSE from_part END,
         to_part = CASE WHEN $8::boolean THEN $9::uuid ELSE to_part END
       WHERE id = $1`,
      [
        id,
        kind,
        data.name !== undefined,
        data.name ?? null,
        data.points ? JSON.stringify(data.points) : null,
        data.fromPart !== undefined,
        data.fromPart ?? null,
        data.toPart !== undefined,
        data.toPart ?? null,
      ],
    );
    await emitEvent(client, { type: "homestead.line_changed", actor, payload: { action: "updated", network: row.network } });
  });
}

export async function removeLine(db: Queryable, id: string, actor: Actor): Promise<void> {
  await withTransaction(db, async (client) => {
    const row = (await client.query<{ network: Network }>(`DELETE FROM homestead_lines WHERE id = $1 RETURNING network`, [id])).rows[0];
    if (!row) throw new AppError("NOT_FOUND", "ligne introuvable");
    await emitEvent(client, { type: "homestead.line_changed", actor, payload: { action: "removed", network: row.network } });
  });
}

// ── Flux estimés ──────────────────────────────────────────────────────

export type PlanFlow = {
  id: string;
  partId: string;
  network: Network;
  direction: FlowDirection;
  name: string;
  perDay: number;
  capacity: number | null;
  haEntityId: string | null;
};

const entityId = z
  .string()
  .regex(/^[a-z0-9_]+\.[a-z0-9_]+$/, "identifiant Home Assistant attendu (sensor.xxx)")
  .max(255);

export const flowInputSchema = z
  .object({
    partId: z.uuid(),
    network: z.enum(NETWORK_IDS),
    direction: z.enum(FLOW_DIRECTION_IDS),
    name: z.string().trim().min(1).max(120),
    perDay: z.number().min(0).max(1_000_000).default(0),
    capacity: z.number().min(0).max(100_000_000).nullish(),
    haEntityId: entityId.nullish(),
  })
  .refine((f) => f.direction === "store" || !f.capacity, "seul un stockage a une capacité");

export const flowPatchSchema = z
  .object({
    name: z.string().trim().min(1).max(120),
    perDay: z.number().min(0).max(1_000_000),
    capacity: z.number().min(0).max(100_000_000).nullable(),
    haEntityId: entityId.nullable(),
  })
  .partial()
  .refine((p) => Object.keys(p).length > 0, "rien à modifier");

type FlowRow = {
  id: string;
  part_id: string;
  network: Network;
  direction: FlowDirection;
  name: string;
  per_day: string;
  capacity: string | null;
  ha_entity_id: string | null;
};

const toFlow = (r: FlowRow): PlanFlow => ({
  id: r.id,
  partId: r.part_id,
  network: r.network,
  direction: r.direction,
  name: r.name,
  perDay: Number(r.per_day),
  capacity: r.capacity === null ? null : Number(r.capacity),
  haEntityId: r.ha_entity_id,
});

export async function listFlows(db: Queryable): Promise<PlanFlow[]> {
  return (
    await db.query<FlowRow>(
      `SELECT f.id, f.part_id, f.network, f.direction, f.name, f.per_day::text, f.capacity::text, f.ha_entity_id
         FROM homestead_flows f JOIN homestead_parts p ON p.id = f.part_id
        WHERE p.archived_at IS NULL AND p.site = 'homestead' ORDER BY f.created_at, f.id`,
    )
  ).rows.map(toFlow);
}

export async function createFlow(db: Queryable, input: z.input<typeof flowInputSchema>, actor: Actor): Promise<string> {
  const data = flowInputSchema.parse(input);
  return withTransaction(db, async (client) => {
    await assertParts(client, [data.partId]);
    const id = (
      await client.query<{ id: string }>(
        `INSERT INTO homestead_flows (part_id, network, direction, name, per_day, capacity, ha_entity_id)
         VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
        [data.partId, data.network, data.direction, data.name, data.perDay, data.capacity ?? null, data.haEntityId ?? null],
      )
    ).rows[0]!.id;
    await emitEvent(client, { type: "homestead.flow_changed", actor, payload: { action: "created", network: data.network } });
    return id;
  });
}

export async function updateFlow(db: Queryable, id: string, patch: z.input<typeof flowPatchSchema>, actor: Actor): Promise<void> {
  const data = flowPatchSchema.parse(patch);
  await withTransaction(db, async (client) => {
    const row = (
      await client.query<{ network: Network; direction: FlowDirection }>(
        `SELECT network, direction FROM homestead_flows WHERE id = $1 FOR UPDATE`,
        [id],
      )
    ).rows[0];
    if (!row) throw new AppError("NOT_FOUND", "flux introuvable");
    if (data.capacity && row.direction !== "store") throw new AppError("INVALID_INPUT", "seul un stockage a une capacité");
    await client.query(
      `UPDATE homestead_flows SET name = coalesce($2, name), per_day = coalesce($3, per_day),
         capacity = CASE WHEN $4::boolean THEN $5::numeric ELSE capacity END,
         ha_entity_id = CASE WHEN $6::boolean THEN $7 ELSE ha_entity_id END
       WHERE id = $1`,
      [
        id,
        data.name ?? null,
        data.perDay ?? null,
        data.capacity !== undefined,
        data.capacity ?? null,
        data.haEntityId !== undefined,
        data.haEntityId ?? null,
      ],
    );
    await emitEvent(client, { type: "homestead.flow_changed", actor, payload: { action: "updated", network: row.network } });
  });
}

export async function removeFlow(db: Queryable, id: string, actor: Actor): Promise<void> {
  await withTransaction(db, async (client) => {
    const row = (await client.query<{ network: Network }>(`DELETE FROM homestead_flows WHERE id = $1 RETURNING network`, [id])).rows[0];
    if (!row) throw new AppError("NOT_FOUND", "flux introuvable");
    await emitEvent(client, { type: "homestead.flow_changed", actor, payload: { action: "removed", network: row.network } });
  });
}

// ── Options de chauffage ──────────────────────────────────────────────

export type HeatOption = {
  id: string;
  kind: HeatKind;
  name: string;
  installCents: number;
  efficiency: number;
  freeShare: number;
  energyPriceCents: number;
  chosen: boolean;
  notes: string | null;
};

export const heatOptionSchema = z.object({
  kind: z.enum(HEAT_KIND_IDS),
  name: z.string().trim().min(1).max(120),
  install: z.number().min(0).max(100_000_000).default(0),
  efficiency: z.number().min(0.1).max(8).optional(),
  freeShare: z.number().int().min(0).max(100).default(0),
  energyPriceCents: z.number().min(0).max(1000).optional(),
  notes: z.string().trim().max(2000).nullish(),
});
export const heatOptionPatchSchema = z
  .object({
    name: z.string().trim().min(1).max(120),
    install: z.number().min(0).max(100_000_000),
    efficiency: z.number().min(0.1).max(8),
    freeShare: z.number().int().min(0).max(100),
    energyPriceCents: z.number().min(0).max(1000),
    notes: z.string().trim().max(2000).nullable(),
    chosen: z.boolean(),
  })
  .partial()
  .refine((p) => Object.keys(p).length > 0, "rien à modifier");

type HeatRow = {
  id: string;
  kind: HeatKind;
  name: string;
  install_cents: string;
  efficiency: string;
  free_share: number;
  energy_price_cents: string;
  chosen: boolean;
  notes: string | null;
};

export async function listHeatOptions(db: Queryable): Promise<HeatOption[]> {
  return (
    await db.query<HeatRow>(
      `SELECT id, kind, name, install_cents::text, efficiency::text, free_share, energy_price_cents::text, chosen, notes
         FROM homestead_heat_options ORDER BY created_at, id`,
    )
  ).rows.map((r) => ({
    id: r.id,
    kind: r.kind,
    name: r.name,
    installCents: Number(r.install_cents),
    efficiency: Number(r.efficiency),
    freeShare: r.free_share,
    energyPriceCents: Number(r.energy_price_cents),
    chosen: r.chosen,
    notes: r.notes,
  }));
}

export async function createHeatOption(db: Queryable, input: z.input<typeof heatOptionSchema>, actor: Actor): Promise<string> {
  const data = heatOptionSchema.parse(input);
  const defaults = HEAT_KINDS[data.kind];
  return withTransaction(db, async (client) => {
    const id = (
      await client.query<{ id: string }>(
        `INSERT INTO homestead_heat_options (kind, name, install_cents, efficiency, free_share, energy_price_cents, notes)
         VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
        [
          data.kind,
          data.name,
          Math.round(data.install * 100),
          data.efficiency ?? defaults.efficiency,
          data.freeShare,
          data.energyPriceCents ?? defaults.priceCents,
          data.notes || null,
        ],
      )
    ).rows[0]!.id;
    await emitEvent(client, { type: "homestead.heat_option_changed", actor, payload: { action: "created" } });
    return id;
  });
}

export async function updateHeatOption(
  db: Queryable,
  id: string,
  patch: z.input<typeof heatOptionPatchSchema>,
  actor: Actor,
): Promise<void> {
  const data = heatOptionPatchSchema.parse(patch);
  await withTransaction(db, async (client) => {
    const exists = await client.query(`SELECT 1 FROM homestead_heat_options WHERE id = $1 FOR UPDATE`, [id]);
    if (!exists.rowCount) throw new AppError("NOT_FOUND", "option introuvable");
    // Une seule option choisie : choisir celle-ci libère l'autre.
    if (data.chosen) await client.query(`UPDATE homestead_heat_options SET chosen = false WHERE chosen AND id <> $1`, [id]);
    await client.query(
      `UPDATE homestead_heat_options SET name = coalesce($2, name), install_cents = coalesce($3, install_cents),
         efficiency = coalesce($4, efficiency), free_share = coalesce($5, free_share),
         energy_price_cents = coalesce($6, energy_price_cents),
         notes = CASE WHEN $7::boolean THEN $8 ELSE notes END, chosen = coalesce($9, chosen)
       WHERE id = $1`,
      [
        id,
        data.name ?? null,
        data.install === undefined ? null : Math.round(data.install * 100),
        data.efficiency ?? null,
        data.freeShare ?? null,
        data.energyPriceCents ?? null,
        data.notes !== undefined,
        data.notes || null,
        data.chosen ?? null,
      ],
    );
    await emitEvent(client, { type: "homestead.heat_option_changed", actor, payload: { action: data.chosen ? "chosen" : "updated" } });
  });
}

export async function removeHeatOption(db: Queryable, id: string, actor: Actor): Promise<void> {
  await withTransaction(db, async (client) => {
    const res = await client.query(`DELETE FROM homestead_heat_options WHERE id = $1`, [id]);
    if (!res.rowCount) throw new AppError("NOT_FOUND", "option introuvable");
    await emitEvent(client, { type: "homestead.heat_option_changed", actor, payload: { action: "removed" } });
  });
}
