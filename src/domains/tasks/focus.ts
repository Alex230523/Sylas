import { z } from "zod";
import type { Actor } from "../../lib/audit/audit";
import { withTransaction, type PoolClient, type Queryable } from "../../lib/db";
import { AppError } from "../../lib/errors";
import { emitEvent } from "../../lib/events/events";
import { remainingAt, type FocusClock } from "../../lib/focus";
import { localDate } from "../../lib/time";
import { getTask, setTaskStatus } from "./tasks";

/**
 * Séances de concentration (plan unique 24). Le temps se lit depuis une échéance absolue
 * (`src/lib/focus.ts`) ; une seule séance ouverte à la fois ; arrivée à zéro, une séance reste
 * ouverte jusqu'à ce qu'Alex dise « Terminé » (la tâche est faite) ou « Arrêter » : la fin est
 * explicite et n'a lieu qu'une fois.
 */
export type FocusSession = FocusClock & {
  id: string;
  taskId: string | null;
  startedAt: Date;
  pausedAt: Date | null;
  endedAt: Date | null;
  outcome: "done" | "stopped" | "replaced" | null;
};

type Row = {
  id: string;
  task_id: string | null;
  started_at: Date;
  planned_seconds: number;
  ends_at: Date | null;
  paused_at: Date | null;
  remaining_seconds: number | null;
  ended_at: Date | null;
  outcome: FocusSession["outcome"];
};

const COLUMNS = "id, task_id, started_at, planned_seconds, ends_at, paused_at, remaining_seconds, ended_at, outcome";

function toSession(r: Row): FocusSession {
  return {
    id: r.id,
    taskId: r.task_id,
    startedAt: r.started_at,
    plannedSeconds: r.planned_seconds,
    endsAt: r.ends_at ? r.ends_at.toISOString() : null,
    remainingSeconds: r.remaining_seconds ?? 0,
    pausedAt: r.paused_at,
    endedAt: r.ended_at,
    outcome: r.outcome,
  };
}

/** La séance ouverte (qui tourne ou en pause), s'il y en a une. */
export async function openFocusSession(db: Queryable): Promise<FocusSession | null> {
  const row = (await db.query<Row>(`SELECT ${COLUMNS} FROM focus_sessions WHERE ended_at IS NULL`)).rows[0];
  return row ? toSession(row) : null;
}

export async function getFocusSession(db: Queryable, id: string): Promise<FocusSession | null> {
  if (!z.uuid().safeParse(id).success) return null;
  const row = (await db.query<Row>(`SELECT ${COLUMNS} FROM focus_sessions WHERE id = $1`, [id])).rows[0];
  return row ? toSession(row) : null;
}

export const focusStartSchema = z.object({
  taskId: z.uuid().nullish(),
  minutes: z.number().int().min(1).max(360),
});

/** Temps réellement passé, pauses exclues, en minutes entières. */
function focusedMinutes(r: Row, now: Date): number {
  const left = r.ends_at ? Math.max(0, (r.ends_at.getTime() - now.getTime()) / 1000) : (r.remaining_seconds ?? 0);
  return Math.max(0, Math.round((r.planned_seconds - left) / 60));
}

async function closeOpen(client: PoolClient, outcome: "done" | "stopped" | "replaced", actor: Actor, id?: string): Promise<Row | null> {
  const now = new Date();
  const row = (
    await client.query<Row>(
      `SELECT ${COLUMNS} FROM focus_sessions WHERE ended_at IS NULL ${id ? "AND id = $1" : ""} FOR UPDATE`,
      id ? [id] : [],
    )
  ).rows[0];
  if (!row) return null;
  // Les secondes restantes sont figées à la fin : l'historique dit combien de temps la séance a duré.
  const left = row.ends_at ? Math.max(0, Math.ceil((row.ends_at.getTime() - now.getTime()) / 1000)) : (row.remaining_seconds ?? 0);
  const ended = (
    await client.query<Row>(
      `UPDATE focus_sessions SET ended_at = $2, outcome = $3, remaining_seconds = $4
        WHERE id = $1 AND ended_at IS NULL RETURNING ${COLUMNS}`,
      [row.id, now, outcome, left],
    )
  ).rows[0]!;
  await emitEvent(client, {
    type: "focus.ended",
    actor,
    payload: { sessionId: row.id, outcome, focusedMinutes: focusedMinutes(row, now) },
  });
  return ended;
}

/**
 * Commence une séance ; une séance encore ouverte (une autre tâche, ou oubliée) est close comme
 * « remplacée » : commencer est un geste explicite, et il n'y a jamais deux minuteurs.
 */
export async function startFocusSession(db: Queryable, input: z.input<typeof focusStartSchema>, actor: Actor): Promise<FocusSession> {
  const data = focusStartSchema.parse(input);
  return withTransaction(db, async (client) => {
    if (data.taskId && !(await getTask(client, data.taskId))) throw new AppError("NOT_FOUND", "tâche introuvable");
    await closeOpen(client, "replaced", actor);
    const seconds = data.minutes * 60;
    const row = (
      await client.query<Row>(
        `INSERT INTO focus_sessions (task_id, planned_seconds, ends_at, remaining_seconds)
         VALUES ($1, $2::int, now() + make_interval(secs => $2::int), $2::int) RETURNING ${COLUMNS}`,
        [data.taskId ?? null, seconds],
      )
    ).rows[0]!;
    await emitEvent(client, {
      type: "focus.started",
      actor,
      payload: { sessionId: row.id, taskId: row.task_id, minutes: data.minutes },
    });
    return toSession(row);
  });
}

async function lockOpen(client: PoolClient, id: string): Promise<Row> {
  if (!z.uuid().safeParse(id).success) throw new AppError("NOT_FOUND", "séance introuvable");
  const row = (await client.query<Row>(`SELECT ${COLUMNS} FROM focus_sessions WHERE id = $1 FOR UPDATE`, [id])).rows[0];
  if (!row) throw new AppError("NOT_FOUND", "séance introuvable");
  if (row.ended_at) throw new AppError("CONFLICT", "cette séance est déjà finie");
  return row;
}

export const focusChangeSchema = z.object({ change: z.enum(["pause", "resume", "extend"]) });

/**
 * Pause (les secondes restantes se figent), reprise (nouvelle échéance) ou « + 10 min ». Une pause
 * d'une séance déjà en pause, ou une reprise d'une séance qui tourne, ne change rien : deux clics ou
 * deux onglets ne décalent pas le minuteur.
 */
export async function changeFocusSession(
  db: Queryable,
  id: string,
  input: z.input<typeof focusChangeSchema>,
  actor: Actor,
): Promise<FocusSession> {
  const { change } = focusChangeSchema.parse(input);
  return withTransaction(db, async (client) => {
    const row = await lockOpen(client, id);
    let sql: string | null = null;
    if (change === "pause" && row.ends_at) {
      sql = `UPDATE focus_sessions SET paused_at = now(), ends_at = NULL,
               remaining_seconds = GREATEST(0, CEIL(EXTRACT(EPOCH FROM ends_at - now())))::int
             WHERE id = $1 RETURNING ${COLUMNS}`;
    } else if (change === "resume" && row.paused_at) {
      sql = `UPDATE focus_sessions SET ends_at = now() + make_interval(secs => remaining_seconds), paused_at = NULL
             WHERE id = $1 RETURNING ${COLUMNS}`;
    } else if (change === "extend") {
      if (row.planned_seconds + 600 > 21600) throw new AppError("INVALID_INPUT", "une séance dure six heures au plus");
      // Arrivé à zéro, « + 10 min » repart de maintenant, pas d'une échéance déjà passée.
      sql = `UPDATE focus_sessions SET planned_seconds = planned_seconds + 600,
               ends_at = CASE WHEN ends_at IS NULL THEN NULL ELSE GREATEST(ends_at, now()) + interval '10 minutes' END,
               remaining_seconds = CASE WHEN ends_at IS NULL THEN remaining_seconds + 600 ELSE remaining_seconds END
             WHERE id = $1 RETURNING ${COLUMNS}`;
    }
    if (!sql) return toSession(row);
    const updated = (await client.query<Row>(sql, [id])).rows[0]!;
    await emitEvent(client, {
      type: "focus.changed",
      actor,
      payload: { sessionId: id, change: change === "pause" ? "paused" : change === "resume" ? "resumed" : "extended" },
    });
    return toSession(updated);
  });
}

export const focusEndSchema = z.object({ outcome: z.enum(["done", "stopped"]) });

/**
 * Fin explicite d'une séance. « done » coche aussi la tâche, dans la même transaction. Une fin déjà
 * enregistrée (double clic, deuxième onglet) ne refait rien : `already` le dit, et la tâche n'est
 * pas cochée deux fois.
 */
export async function endFocusSession(
  db: Queryable,
  id: string,
  input: z.input<typeof focusEndSchema>,
  actor: Actor,
  today = localDate(),
): Promise<{ session: FocusSession; already: boolean }> {
  const { outcome } = focusEndSchema.parse(input);
  return withTransaction(db, async (client) => {
    if (!z.uuid().safeParse(id).success) throw new AppError("NOT_FOUND", "séance introuvable");
    const current = (await client.query<Row>(`SELECT ${COLUMNS} FROM focus_sessions WHERE id = $1 FOR UPDATE`, [id])).rows[0];
    if (!current) throw new AppError("NOT_FOUND", "séance introuvable");
    if (current.ended_at) return { session: toSession(current), already: true };
    const ended = (await closeOpen(client, outcome, actor, id))!;
    if (outcome === "done" && ended.task_id) {
      const task = await getTask(client, ended.task_id, today);
      if (task && task.status !== "done" && task.status !== "cancelled") await setTaskStatus(client, task.id, "done", actor, today);
    }
    return { session: toSession(ended), already: false };
  });
}

/** Secondes restantes d'une séance, à l'heure du serveur. */
export function focusRemaining(session: FocusSession, now = new Date()): number {
  return remainingAt(session, now.getTime());
}

export type FocusDigest = {
  /** Arrivé pendant la séance (depuis son début). */
  newMails: number;
  newNotifications: number;
  /** Parmi elles, celles qu'une séance a empêchées de sonner sur le téléphone. */
  heldNotifications: number;
  /** En tout, séance ou non. */
  unreadNotifications: number;
};

/**
 * Ce qui est arrivé pendant la séance, distinct de ce qui attend en tout (plan unique 24). Les mails
 * comptent ceux reçus depuis le début de la séance dans la boîte de réception, encore ouverts.
 */
export async function focusDigest(db: Queryable, since: Date | null, mailsOn: boolean): Promise<FocusDigest> {
  const [notifications, mails] = await Promise.all([
    db.query<{ unread: number; fresh: number; held: number }>(
      `SELECT count(*) FILTER (WHERE read_at IS NULL)::int AS unread,
              count(*) FILTER (WHERE $1::timestamptz IS NOT NULL AND created_at >= $1)::int AS fresh,
              count(*) FILTER (WHERE $1::timestamptz IS NOT NULL AND created_at >= $1 AND push_held_at IS NOT NULL)::int AS held
         FROM notifications`,
      [since],
    ),
    mailsOn && since
      ? db.query<{ fresh: number }>(
          `SELECT count(*)::int AS fresh FROM mail_messages m JOIN items i ON i.id = m.item_id
            WHERE i.archived_at IS NULL AND m.folder = 'inbox' AND m.handled_at IS NULL AND m.received_at >= $1`,
          [since],
        )
      : null,
  ]);
  const n = notifications.rows[0]!;
  return { newMails: mails?.rows[0]?.fresh ?? 0, newNotifications: n.fresh, heldNotifications: n.held, unreadNotifications: n.unread };
}
