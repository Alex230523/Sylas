import { z } from "zod";
import { withTransaction, type Queryable } from "../../lib/db";
import { audit, type Actor } from "../../lib/audit/audit";
import { AppError } from "../../lib/errors";
import { emitEvent } from "../../lib/events/events";
import { localDate } from "../../lib/time";
import { getTask, isClosed, setTaskStatus } from "../tasks/tasks";
import { getEntity } from "../home/entities";
import { checkServiceCall } from "../home/format";
import { calendarDue, outOfRange } from "./plan-calc";

/**
 * Entretien du Homestead (lot 10, ADR 0037) : des règles par partie, au
 * calendrier (« nettoyer le filtre chaque semaine de mai à septembre ») ou sur
 * un capteur de Home Assistant (« pH entre 7 et 7,6 »). Ce qui se passe : une
 * tâche, une notification, ou un geste de Home Assistant vérifié comme un clic
 * d'Alex (jamais serrure, alarme ni porte motorisée).
 *
 * Ce module dit ce qui est dû ; la règle « Entretien du Homestead »
 * (src/automations/homestead-maintenance.ts) agit.
 */
export type MaintenanceRule = {
  id: string;
  partId: string;
  title: string;
  trigger: "calendar" | "sensor";
  everyDays: number | null;
  months: number[];
  entityId: string | null;
  minValue: number | null;
  maxValue: number | null;
  action: "task" | "notify" | "service";
  service: string | null;
  targetEntity: string | null;
  active: boolean;
  lastDoneOn: string | null;
  inAlarm: boolean;
  taskId: string | null;
  createdOn: string;
};

const entityId = z
  .string()
  .regex(/^[a-z0-9_]+\.[a-z0-9_]+$/, "identifiant Home Assistant attendu (sensor.xxx)")
  .max(255);

const base = z.object({
  partId: z.uuid(),
  title: z.string().trim().min(1).max(200),
  everyDays: z.number().int().min(1).max(730).nullish(),
  months: z.array(z.number().int().min(1).max(12)).max(12).default([]),
  entityId: entityId.nullish(),
  minValue: z.number().nullish(),
  maxValue: z.number().nullish(),
  action: z.enum(["task", "notify", "service"]).default("task"),
  service: z
    .string()
    .regex(/^[a-z_]+\.[a-z_]+$/)
    .nullish(),
  targetEntity: entityId.nullish(),
});

export const maintenanceInputSchema = z.discriminatedUnion("trigger", [
  base.extend({ trigger: z.literal("calendar"), everyDays: z.number().int().min(1).max(730) }),
  base.extend({ trigger: z.literal("sensor"), entityId }),
]);

export const maintenancePatchSchema = z
  .object({
    title: z.string().trim().min(1).max(200),
    everyDays: z.number().int().min(1).max(730),
    months: z.array(z.number().int().min(1).max(12)).max(12),
    minValue: z.number().nullable(),
    maxValue: z.number().nullable(),
    active: z.boolean(),
  })
  .partial()
  .refine((p) => Object.keys(p).length > 0, "rien à modifier");

type Row = {
  id: string;
  part_id: string;
  title: string;
  trigger: MaintenanceRule["trigger"];
  every_days: number | null;
  months: number[];
  entity_id: string | null;
  min_value: string | null;
  max_value: string | null;
  action: MaintenanceRule["action"];
  service: string | null;
  target_entity: string | null;
  active: boolean;
  last_done_on: string | null;
  in_alarm: boolean;
  task_item_id: string | null;
  created_on: string;
};

const SELECT = `SELECT id, part_id, title, trigger, every_days, months, entity_id, min_value::text, max_value::text, action, service,
  target_entity, active, last_done_on::text, in_alarm, task_item_id, (created_at AT TIME ZONE 'Europe/Brussels')::date::text AS created_on
  FROM homestead_maintenance`;

const toRule = (r: Row): MaintenanceRule => ({
  id: r.id,
  partId: r.part_id,
  title: r.title,
  trigger: r.trigger,
  everyDays: r.every_days,
  months: r.months,
  entityId: r.entity_id,
  minValue: r.min_value === null ? null : Number(r.min_value),
  maxValue: r.max_value === null ? null : Number(r.max_value),
  action: r.action,
  service: r.service,
  targetEntity: r.target_entity,
  active: r.active,
  lastDoneOn: r.last_done_on,
  inAlarm: r.in_alarm,
  taskId: r.task_item_id,
  createdOn: r.created_on,
});

export async function listMaintenance(db: Queryable): Promise<MaintenanceRule[]> {
  return (
    await db.query<Row>(
      `${SELECT} m WHERE EXISTS (SELECT 1 FROM homestead_parts p WHERE p.id = m.part_id AND p.archived_at IS NULL) ORDER BY m.created_at, m.id`,
    )
  ).rows.map(toRule);
}

export async function getMaintenance(db: Queryable, id: string): Promise<MaintenanceRule | null> {
  if (!z.uuid().safeParse(id).success) return null;
  const row = (await db.query<Row>(`${SELECT} WHERE id = $1`, [id])).rows[0];
  return row ? toRule(row) : null;
}

/** Un geste automatique passe par les mêmes contrôles qu'un clic sur la page Maison. */
async function assertService(db: Queryable, service: string | null | undefined, target: string | null | undefined): Promise<void> {
  if (!service || !target) throw new AppError("INVALID_INPUT", "un geste demande un service et un appareil");
  const [domain, name] = service.split(".") as [string, string];
  const entity = await getEntity(db, target);
  if (!entity) throw new AppError("NOT_FOUND", "appareil inconnu de Home Assistant (relire la maison)");
  if (entity.domain !== domain) throw new AppError("INVALID_INPUT", "ce geste ne va pas avec cet appareil");
  try {
    checkServiceCall(entity, name, {});
  } catch (error) {
    throw new AppError("FORBIDDEN", error instanceof Error ? error.message : "geste refusé");
  }
}

export async function createMaintenance(db: Queryable, input: z.input<typeof maintenanceInputSchema>, actor: Actor): Promise<string> {
  const data = maintenanceInputSchema.parse(input);
  if (data.trigger === "sensor" && (data.minValue ?? null) === null && (data.maxValue ?? null) === null) {
    throw new AppError("INVALID_INPUT", "donne une limite basse, haute ou les deux");
  }
  if (data.minValue != null && data.maxValue != null && data.minValue > data.maxValue) {
    throw new AppError("INVALID_INPUT", "la limite basse dépasse la limite haute");
  }
  return withTransaction(db, async (client) => {
    if (data.action === "service") await assertService(client, data.service, data.targetEntity);
    const part = await client.query(`SELECT 1 FROM homestead_parts WHERE id = $1 AND archived_at IS NULL`, [data.partId]);
    if (!part.rowCount) throw new AppError("NOT_FOUND", "partie introuvable");
    const id = (
      await client.query<{ id: string }>(
        `INSERT INTO homestead_maintenance (part_id, title, trigger, every_days, months, entity_id, min_value, max_value, action, service, target_entity)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11) RETURNING id`,
        [
          data.partId,
          data.title,
          data.trigger,
          data.trigger === "calendar" ? data.everyDays : null,
          data.months,
          data.trigger === "sensor" ? data.entityId : null,
          data.trigger === "sensor" ? (data.minValue ?? null) : null,
          data.trigger === "sensor" ? (data.maxValue ?? null) : null,
          data.action,
          data.action === "service" ? data.service : null,
          data.action === "service" ? data.targetEntity : null,
        ],
      )
    ).rows[0]!.id;
    await emitEvent(client, { type: "homestead.maintenance_changed", actor, payload: { action: "created" } });
    return id;
  });
}

export async function updateMaintenance(
  db: Queryable,
  id: string,
  patch: z.input<typeof maintenancePatchSchema>,
  actor: Actor,
): Promise<void> {
  const data = maintenancePatchSchema.parse(patch);
  await withTransaction(db, async (client) => {
    const rule = (await client.query<Row>(`${SELECT} WHERE id = $1 FOR UPDATE`, [id])).rows[0];
    if (!rule) throw new AppError("NOT_FOUND", "règle introuvable");
    if (rule.trigger === "calendar" && (data.minValue !== undefined || data.maxValue !== undefined)) {
      throw new AppError("INVALID_INPUT", "une règle au calendrier n'a pas de limites");
    }
    if (rule.trigger === "sensor" && data.everyDays !== undefined)
      throw new AppError("INVALID_INPUT", "une règle sur capteur n'a pas de délai");
    const min = data.minValue !== undefined ? data.minValue : rule.min_value === null ? null : Number(rule.min_value);
    const max = data.maxValue !== undefined ? data.maxValue : rule.max_value === null ? null : Number(rule.max_value);
    if (rule.trigger === "sensor" && min === null && max === null)
      throw new AppError("INVALID_INPUT", "donne une limite basse, haute ou les deux");
    if (min !== null && max !== null && min > max) throw new AppError("INVALID_INPUT", "la limite basse dépasse la limite haute");
    await client.query(
      `UPDATE homestead_maintenance SET title = coalesce($2, title), every_days = coalesce($3, every_days), months = coalesce($4, months),
         min_value = $5, max_value = $6, active = coalesce($7, active),
         in_alarm = CASE WHEN $7 IS FALSE THEN false ELSE in_alarm END
       WHERE id = $1`,
      [id, data.title ?? null, data.everyDays ?? null, data.months ?? null, min, max, data.active ?? null],
    );
    await emitEvent(client, { type: "homestead.maintenance_changed", actor, payload: { action: "updated" } });
  });
}

export async function removeMaintenance(db: Queryable, id: string, actor: Actor): Promise<void> {
  await withTransaction(db, async (client) => {
    const res = await client.query(`DELETE FROM homestead_maintenance WHERE id = $1`, [id]);
    if (!res.rowCount) throw new AppError("NOT_FOUND", "règle introuvable");
    await audit(client, { actor, action: "homestead.maintenance_removed", target: id });
    await emitEvent(client, { type: "homestead.maintenance_changed", actor, payload: { action: "removed" } });
  });
}

/** « C'est fait » : note la date, ferme la tâche ouverte de la règle. */
export async function markMaintenanceDone(db: Queryable, id: string, actor: Actor, today = localDate()): Promise<void> {
  await withTransaction(db, async (client) => {
    const rule = (await client.query<Row>(`${SELECT} WHERE id = $1 FOR UPDATE`, [id])).rows[0];
    if (!rule) throw new AppError("NOT_FOUND", "règle introuvable");
    if (rule.task_item_id) {
      const task = await getTask(client, rule.task_item_id);
      if (task && !isClosed(task.status)) await setTaskStatus(client, task.id, "done", actor, today);
    }
    await client.query(`UPDATE homestead_maintenance SET last_done_on = $2, task_item_id = NULL WHERE id = $1`, [id, today]);
    await emitEvent(client, { type: "homestead.maintenance_changed", actor, payload: { action: "done" } });
  });
}

// ── Ce qui est dû (lu par la règle « Entretien du Homestead ») ──────────

/**
 * Une tâche d'entretien fermée par Alex vaut « c'est fait » à sa date de
 * fermeture : la règle repart de là.
 */
export async function syncClosedTasks(db: Queryable): Promise<number> {
  const res = await db.query(
    `UPDATE homestead_maintenance m SET last_done_on = (t.completed_at AT TIME ZONE 'Europe/Brussels')::date, task_item_id = NULL
       FROM tasks t WHERE t.item_id = m.task_item_id AND t.status IN ('done', 'cancelled')`,
  );
  return res.rowCount ?? 0;
}

export type DueRule = MaintenanceRule & { partName: string; spaceId: string | null; value?: string | null };

async function activeRules(db: Queryable): Promise<DueRule[]> {
  const rows = (
    await db.query<Row & { part_name: string; space_id: string | null }>(
      `SELECT m.id, m.part_id, m.title, m.trigger, m.every_days, m.months, m.entity_id, m.min_value::text, m.max_value::text, m.action,
              m.service, m.target_entity, m.active, m.last_done_on::text, m.in_alarm, m.task_item_id,
              (m.created_at AT TIME ZONE 'Europe/Brussels')::date::text AS created_on, p.name AS part_name, p.space_id
         FROM homestead_maintenance m JOIN homestead_parts p ON p.id = m.part_id
        WHERE m.active AND p.archived_at IS NULL ORDER BY m.created_at, m.id`,
    )
  ).rows;
  return rows.map((r) => ({ ...toRule(r), partName: r.part_name, spaceId: r.space_id }));
}

/** Règles au calendrier dues aujourd'hui, sans tâche encore ouverte. */
export async function dueCalendarRules(db: Queryable, today: string): Promise<DueRule[]> {
  return (await activeRules(db)).filter(
    (r) =>
      r.trigger === "calendar" &&
      !r.taskId &&
      calendarDue({ everyDays: r.everyDays!, months: r.months, lastDoneOn: r.lastDoneOn, createdOn: r.createdOn }, today),
  );
}

export type SensorCheck = { rule: DueRule; value: string | null; out: boolean | null };

/** Règles sur capteur et la valeur actuelle de leur capteur (lue dans la copie de Home Assistant). */
export async function sensorChecks(db: Queryable): Promise<SensorCheck[]> {
  const rules = (await activeRules(db)).filter((r) => r.trigger === "sensor");
  if (!rules.length) return [];
  const states = new Map(
    (
      await db.query<{ entity_id: string; state: string }>(`SELECT entity_id, state FROM home_entities WHERE entity_id = ANY($1::text[])`, [
        rules.map((r) => r.entityId!),
      ])
    ).rows.map((r) => [r.entity_id, r.state]),
  );
  return rules.map((rule) => {
    const value = states.get(rule.entityId!) ?? null;
    return { rule, value, out: outOfRange(value, rule.minValue, rule.maxValue) };
  });
}

export async function recordAlarm(db: Queryable, id: string, inAlarm: boolean): Promise<void> {
  await db.query(
    `UPDATE homestead_maintenance SET in_alarm = $2, last_fired_at = CASE WHEN $2 THEN now() ELSE last_fired_at END WHERE id = $1`,
    [id, inAlarm],
  );
}

export async function recordTask(db: Queryable, id: string, taskId: string): Promise<void> {
  await db.query(`UPDATE homestead_maintenance SET task_item_id = $2, last_fired_at = now() WHERE id = $1`, [id, taskId]);
}
