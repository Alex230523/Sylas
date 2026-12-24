import { randomUUID } from "node:crypto";
import { z } from "zod";
import { audit, type Actor } from "../../lib/audit/audit";
import { withTransaction, type Queryable } from "../../lib/db";
import { AppError } from "../../lib/errors";
import { emitEvent } from "../../lib/events/events";
import { MOVE_FOLDER, type MailMoveOperation } from "./outbox";
import { applyFlag, targets } from "./reading";

/**
 * Les gestes sur une ou plusieurs conversations (Communication V7, M6 et M7) : archiver, mettre à la corbeille,
 * restaurer, lu, non lu, Important. L'effet dans SYLAS est immédiat ; chez le fournisseur, l'opération attend
 * 20 secondes dans la boîte d'envoi, le temps de « Annuler ». Le délai vit en base : il résiste à une navigation
 * ou à un rechargement. Passé ce délai, l'opération part et rien n'est promis de plus — pas même de rappeler ce
 * qui a été fait chez le fournisseur.
 */
export const UNDO_SECONDS = 20;

export const MANAGE_ACTIONS = ["archive", "trash", "restore", "spam", "unspam", "read", "unread", "star", "unstar"] as const;
export type ManageAction = (typeof MANAGE_ACTIONS)[number];

/** Un geste sur « tous les résultats » (étape 11A) vise plus que les lignes visibles, mais reste borné. */
export const MANAGE_MAX = 2000;

export const manageInput = z.strictObject({
  mailIds: z.array(z.uuid()).min(1).max(MANAGE_MAX),
  action: z.enum(MANAGE_ACTIONS),
});

export type ManageResult = {
  group: string;
  until: Date;
  /** Mails changés dans SYLAS. */
  changed: number;
  /** Opérations en file pour le fournisseur, par compte (pour dire les échecs partiels compte par compte). */
  queued: Record<string, number>;
  /** Changés dans SYLAS seulement : déjà supprimés chez le fournisseur, ou brouillons. */
  localOnly: number;
};

const MOVES: Partial<Record<ManageAction, { operation: MailMoveOperation; from: (folder: string) => boolean }>> = {
  archive: { operation: "archive", from: (f) => f === "inbox" },
  trash: { operation: "trash", from: (f) => f !== "trash" },
  restore: { operation: "untrash", from: (f) => f === "trash" },
  // Un mail envoyé ou un brouillon n'est jamais un indésirable : dans un fil, seuls les reçus bougent.
  spam: { operation: "spam", from: (f) => f === "inbox" || f === "archive" || f === "other" },
  unspam: { operation: "unspam", from: (f) => f === "spam" },
};

const INVERSE: Partial<Record<MailMoveOperation, MailMoveOperation>> = {
  trash: "untrash",
  untrash: "trash",
  spam: "unspam",
  unspam: "spam",
};

export async function manageMails(db: Queryable, input: z.input<typeof manageInput>, actor: Actor): Promise<ManageResult> {
  const data = manageInput.parse(input);
  const group = randomUUID();
  return withTransaction(db, async (client) => {
    const rows = await targets(client, [...new Set(data.mailIds)]);
    const queued: Record<string, number> = {};
    let changed = 0;
    let localOnly = 0;
    const move = MOVES[data.action];
    if (move) {
      for (const row of rows.filter((r) => move.from(r.folder))) {
        changed++;
        await client.query(`UPDATE mail_messages SET folder = $2 WHERE item_id = $1`, [row.item_id, MOVE_FOLDER[move.operation]]);
        // L'inverse encore en attente (archiver puis restaurer avant le départ) : l'annuler suffit.
        const inverse = INVERSE[move.operation];
        const cancelled = inverse
          ? await client.query(
              `UPDATE mail_outbox SET status = 'cancelled', done_at = now() WHERE mail_item_id = $1 AND operation = $2 AND status = 'pending'`,
              [row.item_id, inverse],
            )
          : { rowCount: 0 };
        if (cancelled.rowCount) continue;
        if (row.removed || row.folder === "drafts") {
          localOnly++;
          continue;
        }
        const inserted = await client.query(
          `INSERT INTO mail_outbox (connector_id, operation, mail_item_id, undo_group, previous_folder, next_attempt_at)
           VALUES ($1, $2, $3, $4, $5, now() + make_interval(secs => $6))
           ON CONFLICT (mail_item_id, operation) WHERE status = 'pending' AND operation <> 'send' DO NOTHING`,
          [row.connector_id, move.operation, row.item_id, group, row.folder, UNDO_SECONDS],
        );
        if (inserted.rowCount) queued[row.connector_id] = (queued[row.connector_id] ?? 0) + 1;
      }
    } else {
      const flag = {
        read: ["is_read", true, "mark_read", "mark_unread"],
        unread: ["is_read", false, "mark_unread", "mark_read"],
        star: ["is_starred", true, "star", "unstar"],
        unstar: ["is_starred", false, "unstar", "star"],
      } as const;
      const [column, value, operation, inverse] = flag[data.action as keyof typeof flag];
      const result = await applyFlag(client, rows, column, value, operation, inverse, { group, seconds: UNDO_SECONDS });
      changed = result.changed;
      localOnly = rows.filter((r) => r[column] !== value && (r.removed || r.folder === "drafts")).length;
      const counts = await client.query<{ connector_id: string; n: number }>(
        `SELECT connector_id, count(*)::int AS n FROM mail_outbox WHERE undo_group = $1 GROUP BY connector_id`,
        [group],
      );
      for (const r of counts.rows) queued[r.connector_id] = r.n;
    }
    const total = Object.values(queued).reduce((a, b) => a + b, 0);
    if (changed || total)
      await emitEvent(client, { type: "mail.managed", actor, payload: { action: data.action, mails: changed, queued: total } });
    // La corbeille se trace : c'est le seul geste qui retire un mail de toutes les vues ordinaires.
    if (data.action === "spam" && changed) await audit(client, { actor, action: "mail.spam_requested", target: `mails:${changed}` });
    if (data.action === "trash" && changed) await audit(client, { actor, action: "mail.trash_requested", target: `mails:${changed}` });
    return { group, until: new Date(Date.now() + UNDO_SECONDS * 1000), changed, queued, localOnly };
  });
}

export type PendingUndo = { group: string; until: Date; operations: number; label: string };

const UNDO_LABELS: Record<string, [string, string]> = {
  archive: ["mail archivé", "mails archivés"],
  trash: ["mail mis à la corbeille", "mails mis à la corbeille"],
  untrash: ["mail restauré", "mails restaurés"],
  spam: ["mail rangé dans les Indésirables", "mails rangés dans les Indésirables"],
  unspam: ["mail sorti des Indésirables", "mails sortis des Indésirables"],
  mark_read: ["mail marqué lu", "mails marqués lus"],
  mark_unread: ["mail marqué non lu", "mails marqués non lus"],
  star: ["mail marqué important", "mails marqués importants"],
  unstar: ["mail retiré d'Important", "mails retirés d'Important"],
};

/**
 * Le dernier geste encore annulable (la page le relit à chaque affichage : il survit au rechargement).
 * Une opération déjà tentée chez le fournisseur n'en fait plus partie : après un échec, sa prochaine tentative
 * est repoussée de plusieurs minutes, et cette échéance lointaine la faisait passer pour le geste le plus
 * récent. La barre « Annuler » proposait alors ce vieux geste à la place de celui qu'Alex venait de faire.
 */
export async function pendingUndo(db: Queryable, now = new Date()): Promise<PendingUndo | null> {
  const row = (
    await db.query<{ undo_group: string; until: Date; operations: number; operation: string; snooze: boolean }>(
      `SELECT g.undo_group, g.until, g.operations, g.operation, false AS snooze FROM (
         SELECT undo_group, min(next_attempt_at) AS until, count(*)::int AS operations, min(operation) AS operation, max(id) AS last
           FROM mail_outbox WHERE undo_group IS NOT NULL AND status = 'pending' AND attempts = 0 GROUP BY undo_group) g
        WHERE g.until > $1
       UNION ALL
       SELECT undo_group, created_at + make_interval(secs => $2), count(*)::int, 'snooze', true FROM mail_snoozes
        WHERE undo_group IS NOT NULL AND created_at + make_interval(secs => $2) > $1 GROUP BY undo_group, created_at
       ORDER BY until DESC LIMIT 1`,
      [now, UNDO_SECONDS],
    )
  ).rows[0];
  if (!row) return null;
  const words = row.snooze
    ? ["conversation mise en attente", "conversations mises en attente"]
    : (UNDO_LABELS[row.operation] ?? ["action faite", "actions faites"]);
  return {
    group: row.undo_group,
    until: row.until,
    operations: row.operations,
    label: `${row.operations} ${row.operations > 1 ? words[1] : words[0]}`,
  };
}

/**
 * Annule un geste avant son départ : ses opérations en attente sont annulées et SYLAS revient à l'état d'avant
 * (dossier, lu, étoile). Après l'échéance, l'opération est partie ou en train de partir : le refus le dit.
 */
export async function undoGroup(db: Queryable, group: string, actor: Actor, now = new Date()): Promise<{ undone: number }> {
  if (!z.uuid().safeParse(group).success) throw new AppError("NOT_FOUND");
  return withTransaction(db, async (client) => {
    const snoozes = await client.query(`DELETE FROM mail_snoozes WHERE undo_group = $1 AND created_at + make_interval(secs => $3) > $2`, [
      group,
      now,
      UNDO_SECONDS,
    ]);
    const rows = (
      await client.query<{
        id: string;
        operation: string;
        mail_item_id: string;
        previous_folder: string | null;
        next_attempt_at: Date;
        attempts: number;
      }>(
        `SELECT id::text, operation, mail_item_id, previous_folder, next_attempt_at, attempts FROM mail_outbox
          WHERE undo_group = $1 AND status = 'pending' FOR UPDATE`,
        [group],
      )
    ).rows;
    if (!rows.length && !snoozes.rowCount) throw new AppError("CONFLICT", "Ce geste ne peut plus être annulé : il est déjà parti.");
    if (rows.some((r) => r.next_attempt_at <= now)) throw new AppError("CONFLICT", "Le délai d'annulation est dépassé.");
    // Déjà tentée chez le fournisseur (échec, nouvelle tentative programmée) : elle a pu y être appliquée en partie.
    if (rows.some((r) => r.attempts > 0)) throw new AppError("CONFLICT", "Ce geste ne peut plus être annulé : son envoi a déjà commencé.");
    for (const r of rows) {
      await client.query(`UPDATE mail_outbox SET status = 'cancelled', done_at = now() WHERE id = $1`, [r.id]);
      if (r.previous_folder)
        await client.query(`UPDATE mail_messages SET folder = $2 WHERE item_id = $1`, [r.mail_item_id, r.previous_folder]);
      else if (r.operation === "mark_read" || r.operation === "mark_unread")
        await client.query(`UPDATE mail_messages SET is_read = $2 WHERE item_id = $1`, [r.mail_item_id, r.operation === "mark_unread"]);
      else if (r.operation === "star" || r.operation === "unstar")
        await client.query(`UPDATE mail_messages SET is_starred = $2 WHERE item_id = $1`, [r.mail_item_id, r.operation === "unstar"]);
    }
    const undone = rows.length + (snoozes.rowCount ?? 0);
    await emitEvent(client, { type: "mail.undone", actor, payload: { operations: undone } });
    return { undone };
  });
}

// ── Mise en attente ───────────────────────────────────────────────────────────────────────────

export const snoozeInput = z.strictObject({
  mailIds: z.array(z.uuid()).min(1).max(500),
  /** L'instant de retour, ou null pour annuler l'attente. */
  until: z.coerce.date().nullable(),
});

/**
 * Met en attente les conversations de ces mails jusqu'à l'instant choisi (jamais dans le passé), ou lève
 * l'attente. Propre à SYLAS : rien ne change chez le fournisseur, et ce n'est pas l'attente d'une réponse.
 */
export async function snoozeMails(db: Queryable, input: z.input<typeof snoozeInput>, actor: Actor, now = new Date()) {
  const data = snoozeInput.parse(input);
  if (data.until && data.until.getTime() <= now.getTime()) throw new AppError("INVALID_INPUT", "Choisis un moment à venir.");
  const group = randomUUID();
  return withTransaction(db, async (client) => {
    const threads = (
      await client.query<{ connector_id: string; thread_key: string }>(
        `SELECT DISTINCT connector_id, coalesce(thread_id, provider_id) AS thread_key FROM mail_messages WHERE item_id = ANY($1)`,
        [data.mailIds],
      )
    ).rows;
    if (!threads.length) throw new AppError("NOT_FOUND", "Mail introuvable.");
    for (const t of threads) {
      if (data.until)
        await client.query(
          `INSERT INTO mail_snoozes (connector_id, thread_key, until, undo_group, created_at) VALUES ($1, $2, $3, $4, $5)
           ON CONFLICT (connector_id, thread_key) DO UPDATE SET until = $3, undo_group = $4, created_at = $5`,
          [t.connector_id, t.thread_key, data.until, group, now],
        );
      else await client.query(`DELETE FROM mail_snoozes WHERE connector_id = $1 AND thread_key = $2`, [t.connector_id, t.thread_key]);
    }
    await emitEvent(client, { type: "mail.snoozed", actor, payload: { conversations: threads.length, set: data.until !== null } });
    return { conversations: threads.length, group: data.until ? group : null };
  });
}

/** L'attente en cours de la conversation d'un mail (à venir seulement). */
export async function snoozeOf(db: Queryable, mailId: string): Promise<Date | null> {
  const row = (
    await db.query<{ until: Date }>(
      `SELECT s.until FROM mail_snoozes s JOIN mail_messages m ON s.connector_id = m.connector_id AND s.thread_key = coalesce(m.thread_id, m.provider_id)
        WHERE m.item_id = $1 AND s.until > now()`,
      [mailId],
    )
  ).rows[0];
  return row?.until ?? null;
}
