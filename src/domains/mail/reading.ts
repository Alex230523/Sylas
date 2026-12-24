import { z } from "zod";
import type { Actor } from "../../lib/audit/audit";
import { withTransaction, type Queryable } from "../../lib/db";
import { AppError } from "../../lib/errors";
import { emitEvent } from "../../lib/events/events";
import { dismissImportant } from "./important";
import type { MailFlagOperation } from "./outbox";

/**
 * Lu, non lu et « Important » (Communication V7, M5 et M7). L'état change d'abord dans SYLAS, puis une
 * opération part dans la boîte d'envoi du compte (Gmail : libellés UNREAD et STARRED ; Outlook : isRead et
 * drapeau). Une opération en attente annule son inverse : cocher puis décocher ne fait aucun aller-retour
 * chez le fournisseur. Aucun accusé de lecture n'est jamais envoyé à l'expéditeur.
 *
 * Le marquage « lu » vient d'une consultation effective (le lecteur l'a affiché, dans une vue visible) ou
 * d'un geste explicite ; jamais d'un survol, d'un aperçu, d'un clic droit ni d'une relève.
 */
const mailIds = z.array(z.uuid()).min(1).max(200);

export const readInput = z.strictObject({
  mailIds,
  read: z.boolean(),
  /** « vue » : affiché dans le lecteur ; « geste » : bouton, menu, sélection. Gardé dans l'événement. */
  origin: z.enum(["vue", "geste"]).default("geste"),
});

export const starInput = z.strictObject({ mailIds, starred: z.boolean() });

export type Target = { item_id: string; connector_id: string; is_read: boolean; is_starred: boolean; folder: string; removed: boolean };

export async function targets(client: Queryable, ids: string[]): Promise<Target[]> {
  const rows = (
    await client.query<Target>(
      `SELECT item_id, connector_id, is_read, is_starred, folder, removed_remotely_at IS NOT NULL AS removed
         FROM mail_messages WHERE item_id = ANY($1) FOR UPDATE`,
      [ids],
    )
  ).rows;
  if (rows.length !== new Set(ids).size) throw new AppError("NOT_FOUND", "Mail introuvable.");
  return rows;
}

/**
 * Pose l'état local et met l'opération distante en file. Un message supprimé chez le fournisseur ou un
 * brouillon reste local : il n'y a plus rien à changer là-bas, et on ne prétend pas le contraire.
 */
export async function applyFlag(
  client: Queryable,
  rows: Target[],
  column: "is_read" | "is_starred",
  value: boolean,
  operation: MailFlagOperation,
  inverse: MailFlagOperation,
  /** Un geste annulable (V7 M7) : l'opération attend l'échéance avant de partir, dans son groupe. */
  deferred: { group: string; seconds: number } | null = null,
): Promise<{ changed: number; queued: number }> {
  const moving = rows.filter((r) => r[column] !== value);
  let queued = 0;
  for (const row of moving) {
    // L'inverse encore en attente n'était pas parti : l'annuler suffit, le fournisseur a toujours la bonne valeur.
    const cancelled = await client.query(
      `UPDATE mail_outbox SET status = 'cancelled', done_at = now() WHERE mail_item_id = $1 AND operation = $2 AND status = 'pending'`,
      [row.item_id, inverse],
    );
    if (cancelled.rowCount || row.removed || row.folder === "drafts") continue;
    const inserted = await client.query(
      `INSERT INTO mail_outbox (connector_id, operation, mail_item_id, undo_group, next_attempt_at)
       VALUES ($1, $2, $3, $4, now() + make_interval(secs => $5))
       ON CONFLICT (mail_item_id, operation) WHERE status = 'pending' AND operation <> 'send' DO NOTHING`,
      [row.connector_id, operation, row.item_id, deferred?.group ?? null, deferred?.seconds ?? 0],
    );
    queued += inserted.rowCount ?? 0;
  }
  if (moving.length)
    await client.query(`UPDATE mail_messages SET ${column} = $2 WHERE item_id = ANY($1)`, [moving.map((r) => r.item_id), value]);
  // Retirer une étoile, c'est aussi refuser la suggestion : elle ne revient pas avec les mêmes motifs (V7 M5).
  if (column === "is_starred" && !value && moving.length)
    await dismissImportant(
      client,
      moving.map((r) => r.item_id),
    );
  return { changed: moving.length, queued };
}

export async function setMailRead(db: Queryable, input: z.input<typeof readInput>, actor: Actor) {
  const data = readInput.parse(input);
  return withTransaction(db, async (client) => {
    const rows = await targets(client, data.mailIds);
    const result = await applyFlag(
      client,
      rows,
      "is_read",
      data.read,
      data.read ? "mark_read" : "mark_unread",
      data.read ? "mark_unread" : "mark_read",
    );
    // Une conversation revenue de l'attente quitte cet état une fois réellement lue : elle ne revient qu'une fois.
    if (data.read && data.origin === "vue")
      await client.query(
        `DELETE FROM mail_snoozes s USING mail_messages m
          WHERE m.item_id = ANY($1) AND s.connector_id = m.connector_id AND s.thread_key = coalesce(m.thread_id, m.provider_id)
            AND s.until <= now()`,
        [data.mailIds],
      );
    if (result.changed || result.queued)
      await emitEvent(client, {
        type: "mail.read_changed",
        actor,
        payload: { read: data.read, origin: data.origin, mails: result.changed, queued: result.queued },
      });
    return result;
  });
}

export async function setMailStarred(db: Queryable, input: z.input<typeof starInput>, actor: Actor) {
  const data = starInput.parse(input);
  return withTransaction(db, async (client) => {
    const rows = await targets(client, data.mailIds);
    const result = await applyFlag(
      client,
      rows,
      "is_starred",
      data.starred,
      data.starred ? "star" : "unstar",
      data.starred ? "unstar" : "star",
    );
    if (result.changed || result.queued)
      await emitEvent(client, {
        type: "mail.star_changed",
        actor,
        payload: { starred: data.starred, mails: result.changed, queued: result.queued },
      });
    return result;
  });
}

export type SyncState = "synced" | "pending" | "failed";

/**
 * Où en est la synchronisation des marques de chaque mail : « en attente » tant qu'une opération de lecture ou
 * d'étoile n'est pas confirmée par le fournisseur, « échec » si la dernière a échoué. Jamais un faux « fait ».
 */
export async function flagSyncStates(db: Queryable, ids: string[]): Promise<Map<string, { state: SyncState; error: string | null }>> {
  const states = new Map<string, { state: SyncState; error: string | null }>();
  if (!ids.length) return states;
  const rows = (
    await db.query<{ mail_item_id: string; status: "pending" | "failed"; last_error: string | null }>(
      `SELECT DISTINCT ON (mail_item_id) mail_item_id, status, last_error FROM mail_outbox
        WHERE mail_item_id = ANY($1) AND operation IN ('mark_read', 'mark_unread', 'star', 'unstar') AND status IN ('pending', 'failed')
        ORDER BY mail_item_id, id DESC`,
      [ids],
    )
  ).rows;
  for (const id of ids) states.set(id, { state: "synced", error: null });
  for (const r of rows) states.set(r.mail_item_id, { state: r.status, error: r.last_error });
  return states;
}
