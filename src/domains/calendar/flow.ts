import { z } from "zod";
import type { Actor } from "../../lib/audit/audit";
import { withTransaction, type Queryable } from "../../lib/db";
import { AppError } from "../../lib/errors";
import { emitEvent } from "../../lib/events/events";
import { patchOf } from "../../lib/patch";
import { addDays, isLocalDate, localDate, weekdayOf } from "../../lib/time";
import { getTask, listUnscheduledTasks, updateTask, type Task } from "../tasks/tasks";
import { deleteLocalEvent } from "./events";

/**
 * Périodes de flow (17 décembre 2026, demande d'Alex) : des blocs récurrents
 * de travail concentré, posés dans la semaine de l'agenda. Ce ne sont pas des
 * rendez-vous : ils restent dans SYLAS (pas d'envoi vers Apple Calendar) et
 * ne comptent pas comme « déjà pris ». Alex y range des tâches à la main
 * (glisser ou « Choisir »), ou SYLAS lui propose de quoi les remplir — il
 * valide dans « À valider ».
 */
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "heure attendue au format HH:MM");
const slug = z
  .string()
  .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/)
  .max(60);

const flowBlockShape = z.object({
  label: z.string().trim().min(1).max(80),
  /** 1 lundi … 7 dimanche. */
  weekdays: z.array(z.number().int().min(1).max(7)).min(1).max(7),
  startTime: time,
  endTime: time,
  contextId: slug.nullish(),
  autoFill: z.boolean().default(true),
});
export const flowBlockSchema = flowBlockShape
  .extend({ weekdays: flowBlockShape.shape.weekdays.transform((days) => [...new Set(days)].sort()) })
  .refine((b) => b.endTime > b.startTime, { message: "la fin doit être après le début", path: ["endTime"] });
export const flowBlockPatchSchema = patchOf(flowBlockShape);

export type FlowBlock = {
  id: string;
  label: string;
  weekdays: number[];
  startTime: string;
  endTime: string;
  contextId: string | null;
  contextLabel: string | null;
  contextColor: string | null;
  autoFill: boolean;
};

type BlockRow = {
  id: string;
  label: string;
  weekdays: number[];
  start_time: string;
  end_time: string;
  context_id: string | null;
  context_label: string | null;
  context_color: string | null;
  auto_fill: boolean;
};

const BLOCK_SELECT = `SELECT b.id, b.label, b.weekdays, to_char(b.start_time, 'HH24:MI') AS start_time, to_char(b.end_time, 'HH24:MI') AS end_time,
       b.context_id, c.label AS context_label, c.color AS context_color, b.auto_fill
  FROM flow_blocks b LEFT JOIN contexts c ON c.id = b.context_id`;

const toBlock = (r: BlockRow): FlowBlock => ({
  id: r.id,
  label: r.label,
  weekdays: r.weekdays.map(Number),
  startTime: r.start_time,
  endTime: r.end_time,
  contextId: r.context_id,
  contextLabel: r.context_label,
  contextColor: r.context_color,
  autoFill: r.auto_fill,
});

export async function listFlowBlocks(db: Queryable): Promise<FlowBlock[]> {
  const rows = (await db.query<BlockRow>(`${BLOCK_SELECT} WHERE b.archived_at IS NULL ORDER BY b.start_time, b.label`)).rows;
  return rows.map(toBlock);
}

export async function createFlowBlock(db: Queryable, input: z.input<typeof flowBlockSchema>, actor: Actor): Promise<FlowBlock> {
  const data = flowBlockSchema.parse(input);
  return withTransaction(db, async (client) => {
    const id = (
      await client.query<{ id: string }>(
        `INSERT INTO flow_blocks (label, weekdays, start_time, end_time, context_id, auto_fill) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
        [data.label, data.weekdays, data.startTime, data.endTime, data.contextId ?? null, data.autoFill],
      )
    ).rows[0]!.id;
    await emitEvent(client, { type: "flow.block_changed", actor, payload: { change: "created", days: data.weekdays.length } });
    return toBlock((await client.query<BlockRow>(`${BLOCK_SELECT} WHERE b.id = $1`, [id])).rows[0]!);
  });
}

export async function updateFlowBlock(
  db: Queryable,
  id: string,
  patch: z.input<typeof flowBlockPatchSchema>,
  actor: Actor,
): Promise<FlowBlock> {
  const data = flowBlockPatchSchema.parse(patch);
  return withTransaction(db, async (client) => {
    const current = (await client.query<BlockRow>(`${BLOCK_SELECT} WHERE b.id = $1 AND b.archived_at IS NULL FOR UPDATE OF b`, [id]))
      .rows[0];
    if (!current) throw new AppError("NOT_FOUND", "période de flow introuvable");
    const next = flowBlockSchema.parse({
      label: data.label ?? current.label,
      weekdays: data.weekdays ?? current.weekdays.map(Number),
      startTime: data.startTime ?? current.start_time,
      endTime: data.endTime ?? current.end_time,
      contextId: data.contextId === undefined ? current.context_id : data.contextId,
      autoFill: data.autoFill ?? current.auto_fill,
    });
    await client.query(
      `UPDATE flow_blocks SET label = $2, weekdays = $3, start_time = $4, end_time = $5, context_id = $6, auto_fill = $7 WHERE id = $1`,
      [id, next.label, next.weekdays, next.startTime, next.endTime, next.contextId ?? null, next.autoFill],
    );
    // Une tâche rangée un jour que la période ne couvre plus retourne au carnet.
    await client.query(
      `DELETE FROM flow_tasks WHERE flow_block_id = $1 AND on_date >= $3::date
          AND NOT (extract(isodow FROM on_date)::smallint = ANY($2::smallint[]))`,
      // « À partir d'aujourd'hui » à Bruxelles : l'horloge de la base peut être en UTC.
      [id, next.weekdays, localDate()],
    );
    await emitEvent(client, { type: "flow.block_changed", actor, payload: { change: "updated", days: next.weekdays.length } });
    return toBlock((await client.query<BlockRow>(`${BLOCK_SELECT} WHERE b.id = $1`, [id])).rows[0]!);
  });
}

/** Retire une période ; ses tâches à venir retournent au carnet (elles gardent leur jour). */
export async function archiveFlowBlock(db: Queryable, id: string, actor: Actor): Promise<void> {
  await withTransaction(db, async (client) => {
    const done = await client.query(`UPDATE flow_blocks SET archived_at = now() WHERE id = $1 AND archived_at IS NULL`, [id]);
    if (!done.rowCount) throw new AppError("NOT_FOUND", "période de flow introuvable");
    await client.query(`DELETE FROM flow_tasks WHERE flow_block_id = $1`, [id]);
    await emitEvent(client, { type: "flow.block_changed", actor, payload: { change: "archived", days: 0 } });
  });
}

// ── Occurrences et tâches rangées ─────────────────────────────────────────

const minutes = (hhmm: string) => {
  const [h, m] = hhmm.split(":").map(Number) as [number, number];
  return h * 60 + m;
};

export type FlowOccurrence = {
  blockId: string;
  label: string;
  date: string;
  startTime: string;
  endTime: string;
  startMinutes: number;
  endMinutes: number;
  contextLabel: string | null;
  contextColor: string | null;
};

/** Les périodes de ces jours-là (pur). */
export function flowOccurrences(blocks: readonly FlowBlock[], days: readonly string[]): FlowOccurrence[] {
  const result: FlowOccurrence[] = [];
  for (const day of days) {
    const iso = weekdayOf(day) + 1;
    for (const b of blocks) {
      if (!b.weekdays.includes(iso)) continue;
      result.push({
        blockId: b.id,
        label: b.label,
        date: day,
        startTime: b.startTime,
        endTime: b.endTime,
        startMinutes: minutes(b.startTime),
        endMinutes: minutes(b.endTime),
        contextLabel: b.contextLabel,
        contextColor: b.contextColor,
      });
    }
  }
  return result.sort((a, b) => a.date.localeCompare(b.date) || a.startMinutes - b.startMinutes);
}

export type FlowTask = { id: string; title: string; estimateMinutes: number | null; status: string; blockId: string; date: string };

export async function listFlowTasks(db: Queryable, from: string, to: string): Promise<FlowTask[]> {
  return (
    await db.query<FlowTask>(
      `SELECT f.task_item_id AS id, i.title, t.estimate_minutes AS "estimateMinutes", t.status, f.flow_block_id AS "blockId",
              to_char(f.on_date, 'YYYY-MM-DD') AS date
         FROM flow_tasks f JOIN tasks t ON t.item_id = f.task_item_id JOIN items i ON i.id = f.task_item_id
        WHERE f.on_date BETWEEN $1 AND $2 AND i.archived_at IS NULL AND t.status <> 'cancelled'
        ORDER BY f.created_at`,
      [from, to],
    )
  ).rows;
}

export const flowAssignSchema = z.object({
  taskId: z.uuid(),
  blockId: z.uuid(),
  date: z.string().refine(isLocalDate, "date attendue au format AAAA-MM-JJ"),
});

/**
 * Range une tâche dans une période de flow, ce jour-là : la tâche est « à
 * faire » ce jour (elle quitte le carnet) ; aucun événement n'est créé, et
 * ses créneaux à venir sont retirés (elle n'est qu'à un seul endroit).
 */
export async function assignTaskToFlow(
  db: Queryable,
  input: z.input<typeof flowAssignSchema>,
  actor: Actor,
  today = localDate(),
): Promise<void> {
  const data = flowAssignSchema.parse(input);
  await withTransaction(db, async (client) => {
    const block = (
      await client.query<{ weekdays: number[] }>(`SELECT weekdays FROM flow_blocks WHERE id = $1 AND archived_at IS NULL FOR SHARE`, [
        data.blockId,
      ])
    ).rows[0];
    if (!block) throw new AppError("NOT_FOUND", "période de flow introuvable");
    if (!block.weekdays.map(Number).includes(weekdayOf(data.date) + 1))
      throw new AppError("INVALID_INPUT", "cette période de flow n'a pas lieu ce jour-là");
    if (data.date < today) throw new AppError("INVALID_INPUT", "ce jour est déjà passé");
    const task = await getTask(client, data.taskId, today);
    if (!task) throw new AppError("NOT_FOUND", "tâche introuvable");
    if (task.status === "done" || task.status === "cancelled") throw new AppError("CONFLICT", "cette tâche est déjà terminée");
    // Une tâche, un seul endroit (29/12/2026) : rangée dans une période, elle perd ses créneaux à venir
    // (supprimés dans SYLAS, puis dans Apple Calendar). Une série répétée n'est jamais née d'une tâche.
    const slots = (
      await client.query<{ id: string }>(
        `SELECT e.item_id AS id FROM item_links l JOIN calendar_events e ON e.item_id = l.to_item_id
          WHERE l.from_item_id = $1 AND l.relation = 'planned_in' AND e.starts_at >= now()
            AND NOT e.recurring AND e.sync_state <> 'pending_delete'`,
        [data.taskId],
      )
    ).rows;
    for (const slot of slots) await deleteLocalEvent(client, slot.id, actor);
    await client.query(
      `INSERT INTO flow_tasks (task_item_id, flow_block_id, on_date) VALUES ($1, $2, $3)
       ON CONFLICT (task_item_id) DO UPDATE SET flow_block_id = EXCLUDED.flow_block_id, on_date = EXCLUDED.on_date, created_at = now()`,
      [data.taskId, data.blockId, data.date],
    );
    await updateTask(
      client,
      data.taskId,
      { plannedOn: data.date, ...(task.status === "inbox" || task.status === "someday" ? { status: "todo" as const } : {}) },
      actor,
      today,
    );
    await emitEvent(client, { type: "flow.task_assigned", actor, itemId: data.taskId, payload: {} });
  });
}

/** Sort une tâche de sa période (elle garde son jour). */
export async function removeTaskFromFlow(db: Queryable, taskId: string, actor: Actor): Promise<void> {
  await withTransaction(db, async (client) => {
    const removed = await client.query(`DELETE FROM flow_tasks WHERE task_item_id = $1`, [taskId]);
    if (!removed.rowCount) throw new AppError("NOT_FOUND", "cette tâche n'est dans aucune période de flow");
    await emitEvent(client, { type: "flow.task_removed", actor, itemId: taskId, payload: {} });
  });
}

// ── Propositions de SYLAS ─────────────────────────────────────────────────

/** Durée prise par une tâche sans estimation : une demi-heure. */
export const DEFAULT_TASK_MINUTES = 30;

export type FlowFill = { blockId: string; label: string; date: string; taskIds: string[]; titles: string[]; minutes: number };

/**
 * Remplit une période (pur) : les tâches du carnet les plus urgentes qui
 * tiennent dans le temps libre, sans en prendre deux fois, et en laissant une
 * marge (une période pleine à la minute près ne se tient jamais).
 */
export function chooseFlowTasks(
  freeMinutes: number,
  candidates: readonly Pick<Task, "id" | "title" | "estimateMinutes" | "urgency">[],
  taken: ReadonlySet<string>,
  max = 4,
): { taskIds: string[]; titles: string[]; minutes: number } {
  const budget = Math.floor(freeMinutes * 0.85);
  const chosen: { id: string; title: string; minutes: number }[] = [];
  let used = 0;
  for (const t of [...candidates].sort((a, b) => b.urgency - a.urgency)) {
    if (chosen.length >= max) break;
    if (taken.has(t.id)) continue;
    const m = t.estimateMinutes ?? DEFAULT_TASK_MINUTES;
    if (used + m > budget) continue;
    chosen.push({ id: t.id, title: t.title, minutes: m });
    used += m;
  }
  return { taskIds: chosen.map((c) => c.id), titles: chosen.map((c) => c.title), minutes: used };
}

/**
 * Ce que SYLAS propose pour les périodes des `horizon` prochains jours qui
 * ont de la place : rien n'est rangé tant qu'Alex n'a pas validé. Une
 * période qui a déjà une proposition en attente n'en reçoit pas une autre.
 */
export async function planFlowFills(db: Queryable, today = localDate(), horizon = 2): Promise<FlowFill[]> {
  const blocks = (await listFlowBlocks(db)).filter((b) => b.autoFill);
  if (!blocks.length) return [];
  const days = Array.from({ length: horizon }, (_, i) => addDays(today, i));
  const occurrences = flowOccurrences(blocks, days);
  if (!occurrences.length) return [];
  const [assigned, candidates, pending] = await Promise.all([
    listFlowTasks(db, days[0]!, days.at(-1)!),
    listUnscheduledTasks(db, today, 200),
    db.query<{ block_id: string; date: string }>(
      `SELECT payload->>'blockId' AS block_id, payload->>'date' AS date FROM ai_proposals WHERE kind = 'fill_flow' AND status = 'proposed'`,
    ),
  ]);
  const waiting = new Set(pending.rows.map((r) => `${r.block_id}|${r.date}`));
  const taken = new Set<string>();
  const fills: FlowFill[] = [];
  for (const o of occurrences) {
    if (waiting.has(`${o.blockId}|${o.date}`)) continue;
    const used = assigned
      .filter((t) => t.blockId === o.blockId && t.date === o.date)
      .reduce((sum, t) => sum + (t.estimateMinutes ?? DEFAULT_TASK_MINUTES), 0);
    const free = o.endMinutes - o.startMinutes - used;
    if (free < 15) continue;
    const pick = chooseFlowTasks(free, candidates, taken);
    if (!pick.taskIds.length) continue;
    for (const id of pick.taskIds) taken.add(id);
    fills.push({ blockId: o.blockId, label: o.label, date: o.date, ...pick });
  }
  return fills;
}

export const fillFlowSchema = z.object({
  blockId: z.uuid(),
  date: z.string().refine(isLocalDate, "date attendue au format AAAA-MM-JJ"),
  taskIds: z.array(z.uuid()).min(1).max(8),
});

/** Exécute une proposition validée : range ce qui peut encore l'être (une tâche faite entre-temps est passée). */
export async function applyFlowFill(
  db: Queryable,
  input: z.input<typeof fillFlowSchema>,
  actor: Actor,
  today = localDate(),
): Promise<number> {
  const data = fillFlowSchema.parse(input);
  let placed = 0;
  for (const taskId of data.taskIds) {
    const task = await getTask(db, taskId, today);
    if (!task || task.status === "done" || task.status === "cancelled") continue;
    await assignTaskToFlow(db, { taskId, blockId: data.blockId, date: data.date }, actor, today);
    placed++;
  }
  if (!placed) throw new AppError("CONFLICT", "ces tâches sont déjà faites");
  return placed;
}
