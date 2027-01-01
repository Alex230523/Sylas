import { z } from "zod";
import type { Actor } from "../../lib/audit/audit";
import { decryptField, type Keyring } from "../../lib/crypto/field-encryption";
import { withTransaction, type Queryable } from "../../lib/db";
import { AppError } from "../../lib/errors";
import { emitEvent } from "../../lib/events/events";
import { closeThreadAlert } from "./alerts";

/**
 * Lecture et classement des conversations (Communication V7, MSG5 et MSG8).
 *
 * Lecture : chaque fil garde un curseur dans l'ordre natif de la source. Il n'avance que sur une consultation
 * effective (le fil ouvert, visible, son message lu affiché) ou un geste d'Alex — jamais sur la relève, un
 * aperçu, le résumé, un clic droit ou la recherche. Il ne recule jamais sur une consultation. Quand tout le fil
 * est lu, une demande part vers la source par la relève du Mac (Beeper) ; Slack n'en reçoit aucune (SYLAS n'a pas
 * ce droit), et « Non lu » reste local partout : la source ne sait pas le reproduire. Aucun accusé n'est envoyé.
 */
export const threadReadInput = z.strictObject({
  threadId: z.uuid(),
  /** Le dernier message affiché ; absent : tout le fil (« Marquer tout le fil lu »). */
  upToEntryId: z.uuid().optional(),
  read: z.boolean().default(true),
  origin: z.enum(["vue", "geste"]).default("geste"),
});

export type ThreadReadResult = {
  unread: number;
  /** Où part la lecture : vers la source (relève du Mac), ou SYLAS seulement. */
  scope: "source" | "local";
};

async function unreadOf(db: Queryable, threadId: string): Promise<number> {
  return (
    await db.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM message_entries u JOIN message_threads t ON t.id = u.thread_id
        WHERE u.thread_id = $1 AND u.direction = 'in' AND u.deleted_at IS NULL AND (t.read_sort_key IS NULL OR u.sort_key > t.read_sort_key)`,
      [threadId],
    )
  ).rows[0]!.n;
}

export async function setThreadRead(db: Queryable, input: z.input<typeof threadReadInput>, actor: Actor): Promise<ThreadReadResult> {
  const data = threadReadInput.parse(input);
  return withTransaction(db, async (client) => {
    const thread = (
      await client.query<{ read_sort_key: string | null; source: string; latest: string | null; last_in: string | null }>(
        `SELECT t.read_sort_key, a.source,
                (SELECT max(sort_key) FROM message_entries e WHERE e.thread_id = t.id AND e.deleted_at IS NULL) AS latest,
                (SELECT max(sort_key) FROM message_entries e WHERE e.thread_id = t.id AND e.deleted_at IS NULL AND e.direction = 'in') AS last_in
           FROM message_threads t JOIN message_accounts a ON a.id = t.account_id WHERE t.id = $1 FOR UPDATE OF t`,
        [data.threadId],
      )
    ).rows[0];
    if (!thread) throw new AppError("NOT_FOUND", "Conversation introuvable.");

    if (!data.read) {
      // Le dernier entrant redevient non lu, dans SYLAS seulement ; une lecture en attente vers la source tombe.
      const before = thread.last_in
        ? (
            await client.query<{ k: string | null }>(
              `SELECT max(sort_key) AS k FROM message_entries WHERE thread_id = $1 AND sort_key < $2`,
              [data.threadId, thread.last_in],
            )
          ).rows[0]!.k
        : thread.read_sort_key;
      await client.query(`UPDATE message_threads SET read_sort_key = $2, read_at = now() WHERE id = $1`, [data.threadId, before]);
      await client.query(
        `UPDATE message_read_marks SET status = 'cancelled', done_at = now() WHERE thread_id = $1 AND status = 'pending'`,
        [data.threadId],
      );
      await emitEvent(client, { type: "messages.read_changed", actor, payload: { read: false, origin: data.origin, toSource: false } });
      return { unread: await unreadOf(client, data.threadId), scope: "local" };
    }

    let target = thread.latest;
    if (data.upToEntryId) {
      const entry = (
        await client.query<{ sort_key: string }>(`SELECT sort_key FROM message_entries WHERE id = $1 AND thread_id = $2`, [
          data.upToEntryId,
          data.threadId,
        ])
      ).rows[0];
      if (!entry) throw new AppError("NOT_FOUND", "Message introuvable dans cette conversation.");
      target = entry.sort_key;
    }
    // Jamais en arrière : un affichage plus ancien (lien profond, défilement vers le haut) ne défait rien.
    const moved = target !== null && (thread.read_sort_key === null || target > thread.read_sort_key);
    if (moved) await client.query(`UPDATE message_threads SET read_sort_key = $2, read_at = now() WHERE id = $1`, [data.threadId, target]);
    // La source ne sait marquer que le fil entier : on ne lui demande rien tant qu'un message plus récent reste à lire.
    const wholeThread = target !== null && target === thread.latest;
    const toSource = moved && wholeThread && thread.source === "beeper";
    if (toSource) {
      await client.query(
        `UPDATE message_read_marks SET status = 'cancelled', done_at = now() WHERE thread_id = $1 AND status = 'pending'`,
        [data.threadId],
      );
      await client.query(`INSERT INTO message_read_marks (thread_id, up_to_sort_key) VALUES ($1, $2)`, [data.threadId, target]);
    }
    // Lue : son alerte n'attend plus. Une lecture partielle la laisse.
    if (wholeThread) await closeThreadAlert(client, data.threadId);
    if (moved) await emitEvent(client, { type: "messages.read_changed", actor, payload: { read: true, origin: data.origin, toSource } });
    return { unread: await unreadOf(client, data.threadId), scope: thread.source === "beeper" && wholeThread ? "source" : "local" };
  });
}

// ── Relève du Mac : les lectures à reporter dans Beeper ───────────────────────────────────────────

/** `upTo` : clé d'ordre du dernier message vu par Alex ; la relève (2.1) ne marque jamais lu au-delà. */
export type PendingReadMark = { id: string; platform: string; chat: string; upTo: string };

/**
 * Ce que l'agent du Mac doit marquer lu dans Beeper : l'identifiant natif de la conversation (déchiffré pour lui
 * seul, avec son jeton Messages), jamais un contenu. Une demande dont le fil a reçu un message plus récent entre-
 * temps n'est plus envoyée : marquer tout le fil lirait un message qu'Alex n'a pas vu.
 */
export async function pendingReadMarks(db: Queryable, keys: Keyring, limit = 50): Promise<PendingReadMark[]> {
  const rows = (
    await db.query<{
      id: string;
      thread_id: string;
      platform: string;
      native_ref_encrypted: string | null;
      up_to_sort_key: string;
      stale: boolean;
    }>(
      `SELECT r.id::text, r.thread_id, a.platform, t.native_ref_encrypted, r.up_to_sort_key,
              EXISTS (SELECT 1 FROM message_entries e WHERE e.thread_id = r.thread_id AND e.deleted_at IS NULL AND e.sort_key > r.up_to_sort_key) AS stale
         FROM message_read_marks r JOIN message_threads t ON t.id = r.thread_id JOIN message_accounts a ON a.id = t.account_id
        WHERE r.status = 'pending' AND a.source = 'beeper' AND t.excluded_at IS NULL
        ORDER BY r.id LIMIT $1`,
      [Math.min(Math.max(limit, 1), 200)],
    )
  ).rows;
  const marks: PendingReadMark[] = [];
  for (const row of rows) {
    if (row.stale || !row.native_ref_encrypted) {
      await db.query(`UPDATE message_read_marks SET status = 'cancelled', done_at = now() WHERE id = $1`, [row.id]);
      continue;
    }
    marks.push({
      id: row.id,
      platform: row.platform,
      chat: decryptField(keys, row.native_ref_encrypted, `message_threads/${row.thread_id}/native`),
      upTo: row.up_to_sort_key,
    });
  }
  return marks;
}

export const readMarkResultsInput = z.strictObject({
  results: z
    .array(
      z.strictObject({
        id: z.string().regex(/^\d{1,18}$/),
        ok: z.boolean(),
        // Un code court, jamais un message de la source recopié tel quel.
        error: z.enum(["indisponible", "refuse", "introuvable", "autre"]).optional(),
      }),
    )
    .max(200),
});

export async function recordReadMarkResults(db: Queryable, input: z.input<typeof readMarkResultsInput>, actor: Actor) {
  const data = readMarkResultsInput.parse(input);
  return withTransaction(db, async (client) => {
    let done = 0;
    for (const r of data.results) {
      const updated = await client.query(
        `UPDATE message_read_marks SET status = $2, attempts = attempts + 1, last_error = $3, done_at = now()
          WHERE id = $1 AND status = 'pending'`,
        [r.id, r.ok ? "done" : "failed", r.ok ? null : (r.error ?? "autre")],
      );
      done += updated.rowCount ?? 0;
    }
    if (done) await emitEvent(client, { type: "messages.read_reported", actor, payload: { marks: done } });
    return { recorded: done };
  });
}

// ── Classement (MSG5) : favori, épinglage, catégories du fil entier ────────────────────────────────

export const threadFlagInput = z.strictObject({
  threadId: z.uuid(),
  flag: z.enum(["favorite", "pinned", "archived", "translate", "muted"]),
  value: z.boolean(),
});

export async function setThreadFlag(db: Queryable, input: z.input<typeof threadFlagInput>, actor: Actor) {
  const data = threadFlagInput.parse(input);
  const column = { favorite: "favorite_at", pinned: "pinned_at", archived: "archived_at", translate: "translate_at", muted: "muted_at" }[
    data.flag
  ];
  return withTransaction(db, async (client) => {
    const updated = await client.query(
      `UPDATE message_threads SET ${column} = CASE WHEN $2 THEN coalesce(${column}, now()) END WHERE id = $1`,
      [data.threadId, data.value],
    );
    if (!updated.rowCount) throw new AppError("NOT_FOUND", "Conversation introuvable.");
    await emitEvent(client, { type: "messages.thread_settings_changed", actor, payload: { setting: data.flag, value: data.value } });
    return { [data.flag]: data.value };
  });
}

export const threadHandledInput = z.strictObject({ threadId: z.uuid() });

/**
 * « Traité » depuis « À traiter » : la conversation n'attend plus de réponse (elle se finit, rien à répondre).
 * Elle y revient au prochain message reçu ; rien n'est marqué lu, l'échéance de réponse n'est pas touchée.
 */
export async function markThreadHandled(db: Queryable, input: z.input<typeof threadHandledInput>, actor: Actor) {
  const data = threadHandledInput.parse(input);
  return withTransaction(db, async (client) => {
    const updated = await client.query(`UPDATE message_threads SET handled_at = now() WHERE id = $1`, [data.threadId]);
    if (!updated.rowCount) throw new AppError("NOT_FOUND", "Conversation introuvable.");
    await emitEvent(client, { type: "messages.thread_settings_changed", actor, payload: { setting: "handled", value: true } });
    return { handled: true };
  });
}

export const threadCategoriesInput = z.strictObject({
  threadId: z.uuid(),
  categoryIds: z
    .array(z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/))
    .max(22)
    .transform((ids) => [...new Set(ids)]),
});

/** Les catégories choisies par Alex pour la conversation entière — jamais pour un message isolé (choix 24). */
export async function setThreadCategories(db: Queryable, input: z.input<typeof threadCategoriesInput>, actor: Actor) {
  const data = threadCategoriesInput.parse(input);
  return withTransaction(db, async (client) => {
    const thread = await client.query("SELECT 1 FROM message_threads WHERE id = $1", [data.threadId]);
    if (!thread.rowCount) throw new AppError("NOT_FOUND", "Conversation introuvable.");
    const known = await client.query<{ id: string }>("SELECT id FROM communication_categories WHERE id = ANY($1)", [data.categoryIds]);
    if (known.rows.length !== data.categoryIds.length) throw new AppError("INVALID_INPUT", "Catégorie inconnue.");
    await client.query("DELETE FROM message_thread_categories WHERE thread_id = $1 AND NOT (category_id = ANY($2))", [
      data.threadId,
      data.categoryIds,
    ]);
    for (const id of data.categoryIds)
      await client.query(`INSERT INTO message_thread_categories (thread_id, category_id) VALUES ($1, $2) ON CONFLICT DO NOTHING`, [
        data.threadId,
        id,
      ]);
    await emitEvent(client, {
      type: "messages.thread_settings_changed",
      actor,
      payload: { setting: "categories", value: data.categoryIds.length > 0 },
    });
    return { categories: data.categoryIds.length };
  });
}
