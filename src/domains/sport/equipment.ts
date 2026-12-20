import { z } from "zod";
import { AppError } from "../../lib/errors";
import { withTransaction, type Queryable } from "../../lib/db";
import { audit, type Actor } from "../../lib/audit/audit";
import { emitEvent } from "../../lib/events/events";
import { isLocalDate, localDate } from "../../lib/time";

/**
 * Matériel (vélos, chaussures) et son entretien (ADR 0028).
 *
 * Les kilomètres se COMPTENT sur les séances de SYLAS attribuées au matériel
 * (Apple Santé, saisie), à partir d'un compteur de départ : ce sont les
 * données d'Alex. Le compteur de Strava s'affiche à côté quand Strava est
 * branché, mais il n'est jamais gardé (politique de l'API Strava, cache de
 * 7 jours) ; c'est pourquoi le rappel d'entretien ne s'appuie pas dessus.
 */
export type EquipmentKind = "bike" | "shoes";

export const EQUIPMENT_LABELS: Record<EquipmentKind, string> = { bike: "Vélo", shoes: "Chaussures" };

export type MaintenanceState = "ok" | "soon" | "due";

export type Maintenance = {
  id: string;
  equipmentId: string;
  label: string;
  intervalKm: number;
  lastDoneOn: string;
  lastDoneKm: number;
  /** Kilomètres depuis la dernière fois. */
  sinceKm: number;
  /** Kilomètres avant la prochaine fois (négatif : en retard). */
  remainingKm: number;
  state: MaintenanceState;
  taskItemId: string | null;
};

export type Equipment = {
  id: string;
  kind: EquipmentKind;
  name: string;
  initialKm: number;
  isDefault: boolean;
  stravaGearId: string | null;
  retiredAt: Date | null;
  /**
   * Plan unique 39 : l'objet de l'inventaire que ce matériel EST, désigné par
   * son identifiant d'élément (rien n'est recopié). `archived` : l'objet a
   * quitté l'inventaire ; le lien et le kilométrage restent.
   */
  inventory: { itemId: string; title: string; archived: boolean } | null;
  /** Compteur de SYLAS : départ + séances attribuées. */
  km: number;
  sessions: number;
  maintenance: Maintenance[];
};

/**
 * « Bientôt » : il reste moins de 10 % de l'intervalle ou moins de 100 km,
 * mais jamais plus du quart de l'intervalle (un entretien tous les 50 km
 * n'est pas « bientôt » dès qu'il vient d'être fait).
 */
export function maintenanceState(sinceKm: number, intervalKm: number): MaintenanceState {
  const remaining = intervalKm - sinceKm;
  if (remaining <= 0) return "due";
  return remaining <= Math.min(Math.max(100, intervalKm * 0.1), intervalKm * 0.25) ? "soon" : "ok";
}

const round1 = (n: number) => Math.round(n * 10) / 10;

export async function listEquipment(db: Queryable, options: { includeRetired?: boolean } = {}): Promise<Equipment[]> {
  const rows = (
    await db.query<{
      id: string;
      kind: EquipmentKind;
      name: string;
      initial_km: string;
      is_default: boolean;
      strava_gear_id: string | null;
      retired_at: Date | null;
      counted_m: string;
      sessions: number;
      inventory_item_id: string | null;
      inventory_title: string | null;
      inventory_archived: boolean | null;
    }>(
      `SELECT e.id, e.kind, e.name, e.initial_km, e.is_default, e.strava_gear_id, e.retired_at, e.inventory_item_id,
              (SELECT o.title FROM items o WHERE o.id = e.inventory_item_id) AS inventory_title,
              (SELECT o.archived_at IS NOT NULL FROM items o WHERE o.id = e.inventory_item_id) AS inventory_archived,
              coalesce(sum(w.distance_m) FILTER (WHERE w.item_id IS NOT NULL), 0) AS counted_m,
              count(w.item_id)::int AS sessions
         FROM sport_equipment e
         LEFT JOIN workouts w ON w.equipment_id = e.id AND w.status = 'done'
           AND EXISTS (SELECT 1 FROM items i WHERE i.id = w.item_id AND i.archived_at IS NULL)
        WHERE $1 OR e.retired_at IS NULL
        GROUP BY e.id
        ORDER BY e.retired_at NULLS FIRST, e.kind, e.is_default DESC, e.name`,
      [options.includeRetired ?? false],
    )
  ).rows;
  const maintenance = (
    await db.query<{
      id: string;
      equipment_id: string;
      label: string;
      interval_km: number;
      last_done_on: string;
      last_done_km: string;
      task_item_id: string | null;
    }>(
      `SELECT id, equipment_id, label, interval_km, last_done_on::text, last_done_km, task_item_id
         FROM sport_maintenance WHERE archived_at IS NULL ORDER BY label`,
    )
  ).rows;
  return rows.map((r) => {
    const km = round1(Number(r.initial_km) + Number(r.counted_m) / 1000);
    return {
      id: r.id,
      kind: r.kind,
      name: r.name,
      initialKm: Number(r.initial_km),
      isDefault: r.is_default,
      stravaGearId: r.strava_gear_id,
      retiredAt: r.retired_at,
      inventory: r.inventory_item_id
        ? { itemId: r.inventory_item_id, title: r.inventory_title ?? "Objet", archived: r.inventory_archived ?? false }
        : null,
      km,
      sessions: r.sessions,
      maintenance: maintenance
        .filter((m) => m.equipment_id === r.id)
        .map((m) => {
          const sinceKm = round1(Math.max(0, km - Number(m.last_done_km)));
          return {
            id: m.id,
            equipmentId: m.equipment_id,
            label: m.label,
            intervalKm: m.interval_km,
            lastDoneOn: m.last_done_on,
            lastDoneKm: Number(m.last_done_km),
            sinceKm,
            remainingKm: round1(m.interval_km - sinceKm),
            state: maintenanceState(sinceKm, m.interval_km),
            taskItemId: m.task_item_id,
          };
        }),
    };
  });
}

const optionalGear = z
  .string()
  .trim()
  .max(40)
  .nullish()
  .transform((v) => v || null);

export const equipmentInputSchema = z.object({
  kind: z.enum(["bike", "shoes"]),
  name: z.string().trim().min(1).max(80),
  initialKm: z.number().min(0).max(1_000_000).default(0),
  isDefault: z.boolean().default(false),
  stravaGearId: optionalGear,
});

/** Crée (sans `id`) ou modifie un matériel ; un seul matériel par défaut de chaque sorte. */
export async function saveEquipment(
  db: Queryable,
  id: string | null,
  input: z.input<typeof equipmentInputSchema>,
  actor: Actor,
): Promise<string> {
  const data = equipmentInputSchema.parse(input);
  if (id !== null && !z.uuid().safeParse(id).success) throw new AppError("NOT_FOUND", "matériel introuvable");
  return withTransaction(db, async (client) => {
    if (data.isDefault) {
      await client.query(`UPDATE sport_equipment SET is_default = false WHERE kind = $1 AND is_default AND id IS DISTINCT FROM $2`, [
        data.kind,
        id,
      ]);
    }
    let savedId = id;
    if (id) {
      const result = await client.query(
        `UPDATE sport_equipment SET kind = $2, name = $3, initial_km = $4, is_default = $5, strava_gear_id = $6 WHERE id = $1 AND retired_at IS NULL`,
        [id, data.kind, data.name, data.initialKm, data.isDefault, data.stravaGearId],
      );
      if (!result.rowCount) throw new AppError("NOT_FOUND", "matériel introuvable");
    } else {
      savedId = (
        await client.query<{ id: string }>(
          `INSERT INTO sport_equipment (kind, name, initial_km, is_default, strava_gear_id) VALUES ($1, $2, $3, $4, $5) RETURNING id`,
          [data.kind, data.name, data.initialKm, data.isDefault, data.stravaGearId],
        )
      ).rows[0]!.id;
    }
    await audit(client, { actor, action: "sport.equipment_saved", target: savedId, details: { kind: data.kind, created: !id } });
    return savedId!;
  });
}

/** Matériel retiré (vendu, usé) : il garde ses séances, n'est plus proposé, ses rappels s'arrêtent. */
export async function retireEquipment(db: Queryable, id: string, actor: Actor): Promise<void> {
  if (!z.uuid().safeParse(id).success) throw new AppError("NOT_FOUND", "matériel introuvable");
  await withTransaction(db, async (client) => {
    const result = await client.query(
      `UPDATE sport_equipment SET retired_at = now(), is_default = false WHERE id = $1 AND retired_at IS NULL`,
      [id],
    );
    if (!result.rowCount) throw new AppError("NOT_FOUND", "matériel introuvable");
    await client.query(`UPDATE sport_maintenance SET archived_at = now() WHERE equipment_id = $1 AND archived_at IS NULL`, [id]);
    await audit(client, { actor, action: "sport.equipment_retired", target: id });
  });
}

export const maintenanceInputSchema = z.object({
  equipmentId: z.uuid(),
  label: z.string().trim().min(1).max(80),
  intervalKm: z.number().int().min(50).max(100_000),
  /** Dernière fois (aujourd'hui par défaut) ; les kilomètres de ce jour-là sont le compteur actuel. */
  lastDoneOn: z.string().refine(isLocalDate, "date invalide").nullish(),
  lastDoneKm: z.number().min(0).max(1_000_000).nullish(),
});

export async function currentKm(db: Queryable, equipmentId: string): Promise<number> {
  const found = (await listEquipment(db, { includeRetired: true })).find((e) => e.id === equipmentId);
  if (!found) throw new AppError("NOT_FOUND", "matériel introuvable");
  return found.km;
}

export async function addMaintenance(db: Queryable, input: z.input<typeof maintenanceInputSchema>, actor: Actor): Promise<string> {
  const data = maintenanceInputSchema.parse(input);
  return withTransaction(db, async (client) => {
    const km = data.lastDoneKm ?? (await currentKm(client, data.equipmentId));
    const id = (
      await client.query<{ id: string }>(
        `INSERT INTO sport_maintenance (equipment_id, label, interval_km, last_done_on, last_done_km) VALUES ($1, $2, $3, $4, $5) RETURNING id`,
        [data.equipmentId, data.label, data.intervalKm, data.lastDoneOn ?? localDate(), km],
      )
    ).rows[0]!.id;
    await audit(client, { actor, action: "sport.maintenance_saved", target: id, details: { created: true } });
    return id;
  });
}

export async function updateMaintenance(
  db: Queryable,
  id: string,
  input: { label: string; intervalKm: number },
  actor: Actor,
): Promise<void> {
  if (!z.uuid().safeParse(id).success) throw new AppError("NOT_FOUND", "entretien introuvable");
  const data = maintenanceInputSchema.pick({ label: true, intervalKm: true }).parse(input);
  await withTransaction(db, async (client) => {
    const result = await client.query(`UPDATE sport_maintenance SET label = $2, interval_km = $3 WHERE id = $1 AND archived_at IS NULL`, [
      id,
      data.label,
      data.intervalKm,
    ]);
    if (!result.rowCount) throw new AppError("NOT_FOUND", "entretien introuvable");
    await audit(client, { actor, action: "sport.maintenance_saved", target: id, details: { created: false } });
  });
}

export async function archiveMaintenance(db: Queryable, id: string, actor: Actor): Promise<void> {
  if (!z.uuid().safeParse(id).success) throw new AppError("NOT_FOUND", "entretien introuvable");
  await withTransaction(db, async (client) => {
    const result = await client.query(`UPDATE sport_maintenance SET archived_at = now() WHERE id = $1 AND archived_at IS NULL`, [id]);
    if (!result.rowCount) throw new AppError("NOT_FOUND", "entretien introuvable");
    await audit(client, { actor, action: "sport.maintenance_saved", target: id, details: { archived: true } });
  });
}

/**
 * « C'est fait » : le compteur repart d'aujourd'hui (ou du jour donné) avec
 * les kilomètres actuels. Retourne la tâche de rappel ouverte, que l'appelant
 * ferme (le module Tâches s'en charge).
 */
export async function markMaintenanceDone(
  db: Queryable,
  id: string,
  actor: Actor,
  options: { on?: string; automatic?: boolean } = {},
): Promise<{ taskItemId: string | null }> {
  if (!z.uuid().safeParse(id).success) throw new AppError("NOT_FOUND", "entretien introuvable");
  return withTransaction(db, async (client) => {
    const row = (
      await client.query<{ equipment_id: string; task_item_id: string | null }>(
        `SELECT equipment_id, task_item_id FROM sport_maintenance WHERE id = $1 AND archived_at IS NULL FOR UPDATE`,
        [id],
      )
    ).rows[0];
    if (!row) throw new AppError("NOT_FOUND", "entretien introuvable");
    const km = await currentKm(client, row.equipment_id);
    await client.query(`UPDATE sport_maintenance SET last_done_on = $2, last_done_km = $3, task_item_id = NULL WHERE id = $1`, [
      id,
      options.on ?? localDate(),
      km,
    ]);
    await emitEvent(client, {
      type: "sport.maintenance_done",
      actor,
      itemId: row.task_item_id,
      payload: { automatic: options.automatic ?? false },
    });
    return { taskItemId: row.task_item_id };
  });
}

/** Entretiens arrivés à échéance, sans tâche de rappel ouverte (règle « Entretien du matériel »). */
export async function dueMaintenance(db: Queryable): Promise<(Maintenance & { equipmentName: string; equipmentKind: EquipmentKind })[]> {
  return (await listEquipment(db)).flatMap((e) =>
    e.maintenance.filter((m) => m.state === "due").map((m) => ({ ...m, equipmentName: e.name, equipmentKind: e.kind })),
  );
}

/** Entretiens qui ont une tâche de rappel (pour voir si Alex l'a faite). */
export async function maintenanceWithTask(db: Queryable): Promise<{ id: string; taskItemId: string }[]> {
  return (
    await db.query<{ id: string; task_item_id: string }>(
      `SELECT id, task_item_id FROM sport_maintenance WHERE archived_at IS NULL AND task_item_id IS NOT NULL`,
    )
  ).rows.map((r) => ({ id: r.id, taskItemId: r.task_item_id }));
}

export async function setMaintenanceTask(db: Queryable, id: string, taskItemId: string | null): Promise<void> {
  await db.query(`UPDATE sport_maintenance SET task_item_id = $2 WHERE id = $1`, [id, taskItemId]);
}

// ── Plan unique 39 : matériel ↔ inventaire ────────────────────────────────

export const equipmentLinkSchema = z.object({ id: z.uuid(), inventoryItemId: z.uuid().nullable() });

/**
 * Relie un matériel à l'objet de l'inventaire qu'il est (ou l'en détache).
 * L'objet n'est ni créé ni recopié : le matériel garde son nom, son compteur
 * et ses entretiens ; l'inventaire garde sa fiche. Un objet n'a qu'un matériel actif.
 */
export async function linkEquipmentInventory(db: Queryable, input: z.input<typeof equipmentLinkSchema>, actor: Actor): Promise<void> {
  const { id, inventoryItemId } = equipmentLinkSchema.parse(input);
  await withTransaction(db, async (client) => {
    const equipment = (
      await client.query<{ retired_at: Date | null }>(`SELECT retired_at FROM sport_equipment WHERE id = $1 FOR UPDATE`, [id])
    ).rows[0];
    if (!equipment) throw new AppError("NOT_FOUND", "matériel introuvable");
    if (inventoryItemId) {
      const object = (
        await client.query<{ archived: boolean }>(
          `SELECT archived_at IS NOT NULL AS archived FROM items WHERE id = $1 AND kind = 'object'`,
          [inventoryItemId],
        )
      ).rows[0];
      if (!object) throw new AppError("INVALID_INPUT", "choisis un objet de l'inventaire");
      if (object.archived) throw new AppError("INVALID_INPUT", "cet objet a été retiré de l'inventaire");
      const taken = await client.query(`SELECT 1 FROM sport_equipment WHERE inventory_item_id = $1 AND retired_at IS NULL AND id <> $2`, [
        inventoryItemId,
        id,
      ]);
      if (taken.rowCount) throw new AppError("CONFLICT", "cet objet est déjà relié à un autre matériel");
    }
    await client.query(`UPDATE sport_equipment SET inventory_item_id = $2 WHERE id = $1`, [id, inventoryItemId]);
    await audit(client, { actor, action: "sport.equipment_saved", target: id, details: { inventoryLinked: inventoryItemId !== null } });
  });
}

/** Les objets de l'inventaire encore libres, pour relier un matériel (titre seulement). */
export async function inventoryChoices(db: Queryable): Promise<{ itemId: string; title: string }[]> {
  return (
    await db.query<{ id: string; title: string }>(
      `SELECT i.id, i.title FROM items i
        WHERE i.kind = 'object' AND i.archived_at IS NULL
          AND NOT EXISTS (SELECT 1 FROM sport_equipment e WHERE e.inventory_item_id = i.id AND e.retired_at IS NULL)
        ORDER BY lower(i.title) LIMIT 500`,
    )
  ).rows.map((r) => ({ itemId: r.id, title: r.title }));
}

/** Le matériel de sport qu'est un objet de l'inventaire, pour sa fiche (kilométrage lu, pas recopié). */
export async function equipmentForObject(db: Queryable, itemId: string): Promise<Equipment | null> {
  if (!z.uuid().safeParse(itemId).success) return null;
  return (await listEquipment(db, { includeRetired: true })).find((e) => e.inventory?.itemId === itemId) ?? null;
}
