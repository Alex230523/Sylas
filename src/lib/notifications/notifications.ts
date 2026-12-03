import { z } from "zod";
import { withTransaction, type Queryable } from "../db";
import { emitEvent } from "../events/events";

/**
 * Notifications de SYLAS : visibles dans le cockpit, et poussées sur
 * l'iPhone pour les niveaux « warning » et « critical » (worker, consommateur
 * « notifications.push » du journal d'événements).
 *
 * `dedupeKey` évite d'empiler la même alerte : tant qu'une notification avec
 * cette clé n'est pas lue, une nouvelle avec la même clé est ignorée.
 */
export const NOTIFICATION_LEVELS = ["info", "success", "warning", "critical"] as const;
export type NotificationLevel = (typeof NOTIFICATION_LEVELS)[number];

/** Niveaux envoyés en notification push (les autres restent dans SYLAS). */
export const PUSHED_LEVELS: ReadonlySet<NotificationLevel> = new Set(["warning", "critical"]);

export const notificationInputSchema = z.object({
  level: z.enum(NOTIFICATION_LEVELS),
  title: z.string().trim().min(1).max(200),
  body: z.string().trim().max(2000).nullish(),
  href: z
    .string()
    .regex(/^\/(?!\/)/, "lien interne uniquement")
    .nullish(),
  itemId: z.uuid().nullish(),
  source: z.string().min(1).max(80),
  dedupeKey: z.string().min(1).max(200).nullish(),
  /** Envoyer aussi sur l'iPhone une notification « info » ou « success » (briefing du matin…). */
  push: z.boolean().default(false),
});

export type NotificationInput = z.input<typeof notificationInputSchema>;

export type Notification = {
  id: string;
  created_at: Date;
  level: NotificationLevel;
  title: string;
  body: string | null;
  href: string | null;
  item_id: string | null;
  source: string;
  read_at: Date | null;
  pushed_at: Date | null;
  push: boolean;
};

const COLUMNS = "id, created_at, level, title, body, href, item_id, source, read_at, pushed_at, push";

/** Crée une notification. Retourne `null` si une alerte identique non lue existe déjà. */
export async function notify(db: Queryable, input: NotificationInput): Promise<Notification | null> {
  const data = notificationInputSchema.parse(input);
  return withTransaction(db, async (client) => {
    const result = await client.query<Notification>(
      `INSERT INTO notifications (level, title, body, href, item_id, source, dedupe_key, push)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       ON CONFLICT (dedupe_key) WHERE dedupe_key IS NOT NULL AND read_at IS NULL DO NOTHING
       RETURNING ${COLUMNS}`,
      [data.level, data.title, data.body ?? null, data.href ?? null, data.itemId ?? null, data.source, data.dedupeKey ?? null, data.push],
    );
    const notification = result.rows[0];
    if (!notification) return null;
    await emitEvent(client, {
      type: "notification.created",
      actor: "system",
      itemId: notification.item_id,
      payload: { notificationId: notification.id, level: notification.level },
    });
    return notification;
  });
}

/**
 * Une notification avec cette clé existe-t-elle déjà, lue ou non ? Pour un
 * rappel qui ne doit venir QU'UNE fois (anniversaire, préparation d'un
 * rendez-vous) : `dedupeKey` seul le referait dès que l'ancienne est lue.
 */
export async function notificationExists(db: Queryable, dedupeKey: string): Promise<boolean> {
  const result = await db.query(`SELECT 1 FROM notifications WHERE dedupe_key = $1 LIMIT 1`, [dedupeKey]);
  return result.rowCount !== null && result.rowCount > 0;
}

export async function listNotifications(db: Queryable, options: { unreadOnly?: boolean; limit?: number } = {}): Promise<Notification[]> {
  const result = await db.query<Notification>(
    `SELECT ${COLUMNS} FROM notifications
      WHERE NOT $1 OR read_at IS NULL
      ORDER BY created_at DESC
      LIMIT $2`,
    [options.unreadOnly ?? false, Math.min(Math.max(options.limit ?? 30, 1), 200)],
  );
  return result.rows;
}

export async function unreadCount(db: Queryable): Promise<number> {
  const result = await db.query<{ count: number }>(`SELECT count(*)::int AS count FROM notifications WHERE read_at IS NULL`);
  return result.rows[0]!.count;
}

export async function markRead(db: Queryable, ids: string[] | "all"): Promise<number> {
  if (ids !== "all" && !ids.length) return 0;
  const result =
    ids === "all"
      ? await db.query(`UPDATE notifications SET read_at = now() WHERE read_at IS NULL`)
      : await db.query(`UPDATE notifications SET read_at = now() WHERE read_at IS NULL AND id = ANY($1::uuid[])`, [ids]);
  return result.rowCount ?? 0;
}

export async function getNotification(db: Queryable, id: string): Promise<Notification | undefined> {
  const result = await db.query<Notification>(`SELECT ${COLUMNS} FROM notifications WHERE id = $1`, [id]);
  return result.rows[0];
}
