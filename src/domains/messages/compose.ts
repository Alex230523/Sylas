import { randomUUID } from "node:crypto";
import { z } from "zod";
import type { Actor } from "../../lib/audit/audit";
import { audit } from "../../lib/audit/audit";
import { decryptField, encryptField, keyedDigest, type Keyring } from "../../lib/crypto/field-encryption";
import { withTransaction, type Queryable } from "../../lib/db";
import { AppError } from "../../lib/errors";
import { emitEvent } from "../../lib/events/events";
import { relayOverview } from "./relay";
import { ENTRY_CONTEXT } from "./contexts";

/**
 * Rédaction et réponse dans Messages (Communication V7, MSG9).
 *
 * - Le brouillon est gardé par propriétaire, conversation et sous-fil, chiffré : changer de conversation ne le
 *   déplace jamais, et il reste jusqu'à ce qu'Alex le supprime ou que l'envoi soit confirmé.
 * - L'envoi n'existe que là où il est autorisé ET testé : une conversation Beeper dont l'agent du Mac, en service,
 *   déclare l'envoi pour ce réseau. Ailleurs, l'écran propose « Copier le brouillon » et « Ouvrir dans … ».
 * - Un envoi passe par une file : le même jeton (double clic, reprise réseau) ne crée qu'un envoi ; le compte, le fil
 *   et le droit sont revérifiés au dernier moment ; l'agent le prend, puis dit s'il est parti. Une issue incertaine
 *   se vérifie dans l'historique avant tout nouvel essai, et l'écho du message dans le fil confirme l'envoi.
 * - Texte simple seulement : aucune balise ni bloc des Mails. Rien n'est jamais envoyé automatiquement.
 */
export const SEND_TEXT_MAX = 4_000;
export const DRAFT_TEXT_MAX = 8_000;
/** Au-delà, un envoi pris par l'agent sans réponse est « à vérifier » : il est peut-être parti. */
export const CLAIM_TIMEOUT_MS = 10 * 60_000;
const TEXT_CONTEXT = "message_sends/text";

const conversationKey = z.string().regex(/^(thread|slack|shared)\/[A-Za-z0-9:._-]{1,120}$/);
const subThread = z.string().max(120).default("");

export type DraftView = {
  id: string;
  text: string;
  replyTo: { entryId: string; author: string | null; excerpt: string } | null;
  revision: number;
  updatedAt: Date;
};

type StoredDraft = { text: string };

const threadOf = (key: string) => (key.startsWith("thread/") ? key.slice("thread/".length) : null);

async function entryPreview(db: Queryable, keys: Keyring, entryId: string) {
  const row = (
    await db.query<{ id: string; content_encrypted: string; deleted_at: Date | null }>(
      `SELECT id, content_encrypted, deleted_at FROM message_entries WHERE id = $1`,
      [entryId],
    )
  ).rows[0];
  if (!row) return null;
  if (row.deleted_at) return { entryId, author: null, excerpt: "Message supprimé" };
  const content = JSON.parse(decryptField(keys, row.content_encrypted, `message_entries/${row.id}`)) as {
    author: string | null;
    text: string;
  };
  return { entryId, author: content.author, excerpt: content.text.replace(/\s+/g, " ").slice(0, 140) || "Pièce jointe" };
}

export const draftKeyInput = z.strictObject({ conversationKey, subThread });

export async function getMessageDraft(db: Queryable, keys: Keyring, input: z.input<typeof draftKeyInput>): Promise<DraftView | null> {
  const data = draftKeyInput.parse(input);
  const row = (
    await db.query<{ id: string; content_encrypted: string; reply_to_entry: string | null; revision: number; updated_at: Date }>(
      `SELECT id, content_encrypted, reply_to_entry, revision, updated_at FROM message_drafts
        WHERE owner = 'owner' AND conversation_key = $1 AND sub_thread = $2`,
      [data.conversationKey, data.subThread],
    )
  ).rows[0];
  if (!row) return null;
  const { text } = JSON.parse(decryptField(keys, row.content_encrypted, `message_drafts/${row.id}`)) as StoredDraft;
  return {
    id: row.id,
    text,
    replyTo: row.reply_to_entry ? await entryPreview(db, keys, row.reply_to_entry) : null,
    revision: row.revision,
    updatedAt: row.updated_at,
  };
}

export const draftSaveInput = z.strictObject({
  conversationKey,
  subThread,
  text: z.string().max(DRAFT_TEXT_MAX),
  replyToEntry: z.uuid().nullable().default(null),
  /** La révision lue : une autre fenêtre qui a écrit entre-temps n'est jamais écrasée en silence. */
  revision: z.number().int().min(0).default(0),
});

/** Enregistre le brouillon (vide et sans citation : il disparaît). Rend la nouvelle révision. */
export async function saveMessageDraft(
  db: Queryable,
  keys: Keyring,
  input: z.input<typeof draftSaveInput>,
  actor: Actor,
): Promise<{ revision: number; deleted: boolean }> {
  const data = draftSaveInput.parse(input);
  const threadId = threadOf(data.conversationKey);
  return withTransaction(db, async (client) => {
    if (threadId) {
      const thread = await client.query(`SELECT 1 FROM message_threads WHERE id = $1`, [threadId]);
      if (!thread.rowCount) throw new AppError("NOT_FOUND", "Conversation introuvable.");
    }
    if (data.replyToEntry) {
      const entry = await client.query(`SELECT 1 FROM message_entries WHERE id = $1 AND thread_id = $2`, [data.replyToEntry, threadId]);
      if (!entry.rowCount) throw new AppError("INVALID_INPUT", "Le message cité n'appartient pas à cette conversation.");
    }
    const current = (
      await client.query<{ id: string; revision: number }>(
        `SELECT id, revision FROM message_drafts WHERE owner = 'owner' AND conversation_key = $1 AND sub_thread = $2 FOR UPDATE`,
        [data.conversationKey, data.subThread],
      )
    ).rows[0];
    if (current && data.revision !== current.revision)
      throw new AppError("CONFLICT", "Le brouillon a changé dans une autre fenêtre : recharge-le.");
    if (!data.text.trim() && !data.replyToEntry) {
      if (current) await client.query(`DELETE FROM message_drafts WHERE id = $1`, [current.id]);
      if (current) await emitEvent(client, { type: "messages.draft_changed", actor, payload: { action: "deleted" } });
      return { revision: 0, deleted: true };
    }
    const id = current?.id ?? randomUUID();
    const content = encryptField(keys, JSON.stringify({ text: data.text } satisfies StoredDraft), `message_drafts/${id}`);
    const revision = (current?.revision ?? 0) + 1;
    if (current)
      await client.query(`UPDATE message_drafts SET content_encrypted = $2, reply_to_entry = $3, revision = $4 WHERE id = $1`, [
        id,
        content,
        data.replyToEntry,
        revision,
      ]);
    else
      await client.query(
        `INSERT INTO message_drafts (id, conversation_key, thread_id, sub_thread, content_encrypted, reply_to_entry, revision)
         VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [id, data.conversationKey, threadId, data.subThread, content, data.replyToEntry, revision],
      );
    // Un seul événement à la création : l'enregistrement automatique n'inonde pas le journal (qui ne s'efface pas).
    if (!current) await emitEvent(client, { type: "messages.draft_changed", actor, payload: { action: "created" } });
    return { revision, deleted: false };
  });
}

export async function deleteMessageDraft(db: Queryable, input: z.input<typeof draftKeyInput>, actor: Actor) {
  const data = draftKeyInput.parse(input);
  return withTransaction(db, async (client) => {
    const removed = await client.query(`DELETE FROM message_drafts WHERE owner = 'owner' AND conversation_key = $1 AND sub_thread = $2`, [
      data.conversationKey,
      data.subThread,
    ]);
    if (removed.rowCount) await emitEvent(client, { type: "messages.draft_changed", actor, payload: { action: "deleted" } });
    return { deleted: Boolean(removed.rowCount) };
  });
}

// ── Peut-on envoyer d'ici ? ─────────────────────────────────────────────────────────────────────

export type SendCapability = {
  available: boolean;
  /** Pourquoi l'envoi n'est pas proposé ici (le brouillon, la copie et l'ouverture restent). */
  reason: string | null;
  platform: string | null;
  group: boolean;
};

export async function sendCapability(db: Queryable, conversationKeyValue: string, now = new Date()): Promise<SendCapability> {
  const threadId = threadOf(conversationKeyValue);
  if (!threadId)
    return {
      available: false,
      reason: conversationKeyValue.startsWith("slack/")
        ? "Slack est relié en lecture seulement : réponds dans Slack."
        : "Extrait partagé à la main : réponds dans l'application d'origine.",
      platform: conversationKeyValue.startsWith("slack/") ? "Slack" : null,
      group: false,
    };
  const thread = (
    await db.query<{ platform: string; source: string; kind: string; excluded: boolean }>(
      `SELECT a.platform, a.source, t.kind, t.excluded_at IS NOT NULL AS excluded
         FROM message_threads t JOIN message_accounts a ON a.id = t.account_id WHERE t.id = $1`,
      [threadId],
    )
  ).rows[0];
  if (!thread) return { available: false, reason: "Conversation introuvable.", platform: null, group: false };
  const base = { platform: thread.platform, group: thread.kind !== "direct" };
  if (thread.excluded) return { ...base, available: false, reason: "Conversation exclue de SYLAS." };
  if (thread.source !== "beeper") return { ...base, available: false, reason: `${thread.platform} est relié en lecture seulement.` };
  const relay = await relayOverview(db, now);
  if (relay.state !== "fresh") return { ...base, available: false, reason: "La relève du Mac ne répond pas en ce moment." };
  const account = relay.report?.accounts.find((a) => a.platform === thread.platform);
  if (!account?.send)
    return { ...base, available: false, reason: `L'envoi vers ${thread.platform} n'est pas encore testé par la relève du Mac.` };
  if (account.state !== "ok") return { ...base, available: false, reason: `La relève du Mac signale un souci avec ${thread.platform}.` };
  return { ...base, available: true, reason: null };
}

// ── La file d'envoi ─────────────────────────────────────────────────────────────────────────────

export const SEND_STATUS_LABEL = {
  pending: "En cours",
  claimed: "En cours",
  sent: "Envoyé",
  failed: "Échec",
  uncertain: "Envoi à vérifier",
  cancelled: "Annulé",
} as const;
export type SendStatus = keyof typeof SEND_STATUS_LABEL;

export type SendView = {
  id: string;
  text: string;
  status: SendStatus;
  error: string | null;
  createdAt: Date;
  entryId: string | null;
};

const textDigest = (keys: Keyring, text: string) => keyedDigest(keys, text.trim(), TEXT_CONTEXT);

/** Un envoi pris par l'agent et resté sans réponse trop longtemps devient « à vérifier » : il est peut-être parti. */
async function expireClaims(db: Queryable, now: Date) {
  await db.query(
    `UPDATE message_sends SET status = 'uncertain', error_code = 'delai'
      WHERE status = 'claimed' AND claimed_at < $1`,
    [new Date(now.getTime() - CLAIM_TIMEOUT_MS)],
  );
}

export const sendInput = z.strictObject({
  conversationKey,
  subThread,
  clientToken: z.uuid(),
  text: z.string().max(SEND_TEXT_MAX),
});

export async function queueMessageSend(
  db: Queryable,
  keys: Keyring,
  input: z.input<typeof sendInput>,
  actor: Actor,
  now = new Date(),
): Promise<{ send: SendView; duplicate: boolean }> {
  const data = sendInput.parse(input);
  const text = data.text.trim();
  if (!text) throw new AppError("INVALID_INPUT", "Le message est vide.");
  return withTransaction(db, async (client) => {
    const existing = await client.query<{ id: string }>(`SELECT id FROM message_sends WHERE client_token = $1`, [data.clientToken]);
    if (existing.rows[0]) return { send: (await sendView(client, keys, existing.rows[0].id))!, duplicate: true };
    // Le compte, le fil et le droit d'envoyer sont relus au dernier moment, dans la transaction de l'envoi.
    const capability = await sendCapability(client, data.conversationKey, now);
    if (!capability.available) throw new AppError("FORBIDDEN", capability.reason ?? "Envoi impossible d'ici.");
    const threadId = threadOf(data.conversationKey)!;
    const id = randomUUID();
    await client.query(
      `INSERT INTO message_sends (id, thread_id, sub_thread, client_token, content_encrypted, text_digest)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [
        id,
        threadId,
        data.subThread,
        data.clientToken,
        encryptField(keys, JSON.stringify({ text }), `message_sends/${id}`),
        textDigest(keys, text),
      ],
    );
    // Le texte part dans la file : le brouillon de la conversation est vidé, et revient d'un geste si l'envoi échoue.
    await client.query(`DELETE FROM message_drafts WHERE owner = 'owner' AND conversation_key = $1 AND sub_thread = $2`, [
      data.conversationKey,
      data.subThread,
    ]);
    await emitEvent(client, { type: "messages.send_changed", actor, payload: { status: "pending" } });
    await audit(client, {
      actor,
      action: "messages.send_queued",
      target: id,
      details: { platform: capability.platform, group: capability.group, length: [...text].length },
    });
    return { send: (await sendView(client, keys, id))!, duplicate: false };
  });
}

async function sendView(db: Queryable, keys: Keyring, id: string): Promise<SendView | null> {
  const row = (
    await db.query<{
      id: string;
      content_encrypted: string;
      status: SendStatus;
      error_code: string | null;
      created_at: Date;
      entry_id: string | null;
    }>(`SELECT id, content_encrypted, status, error_code, created_at, entry_id FROM message_sends WHERE id = $1`, [id])
  ).rows[0];
  if (!row) return null;
  const { text } = JSON.parse(decryptField(keys, row.content_encrypted, `message_sends/${row.id}`)) as { text: string };
  return { id: row.id, text, status: row.status, error: row.error_code, createdAt: row.created_at, entryId: row.entry_id };
}

/** Les envois récents d'une conversation, pour afficher leur état sous le fil. */
export async function listMessageSends(db: Queryable, keys: Keyring, threadId: string, now = new Date()): Promise<SendView[]> {
  await expireClaims(db, now);
  const ids = await db.query<{ id: string }>(
    `SELECT id FROM message_sends WHERE thread_id = $1 AND status <> 'cancelled'
       AND (status <> 'sent' OR done_at > $2) ORDER BY created_at DESC LIMIT 20`,
    [threadId, new Date(now.getTime() - 24 * 3_600_000)],
  );
  const out: SendView[] = [];
  for (const { id } of ids.rows) {
    const view = await sendView(db, keys, id);
    if (view) out.push(view);
  }
  return out.reverse();
}

export const sendIdInput = z.strictObject({ id: z.uuid() });

/**
 * « Envoi à vérifier » : avant tout nouvel essai, on cherche le message dans l'historique du fil (un message envoyé
 * par Alex, au même texte, depuis l'envoi). Trouvé : envoyé. Sinon : échec, et le nouvel essai devient possible.
 */
export async function verifyMessageSend(db: Queryable, keys: Keyring, input: z.input<typeof sendIdInput>, actor: Actor): Promise<SendView> {
  const { id } = sendIdInput.parse(input);
  return withTransaction(db, async (client) => {
    const send = (
      await client.query<{ thread_id: string; text_digest: string; created_at: Date; status: SendStatus }>(
        `SELECT thread_id, text_digest, created_at, status FROM message_sends WHERE id = $1 FOR UPDATE`,
        [id],
      )
    ).rows[0];
    if (!send) throw new AppError("NOT_FOUND");
    if (send.status !== "uncertain") return (await sendView(client, keys, id))!;
    const entries = await client.query<{ id: string; content_encrypted: string }>(
      `SELECT id, content_encrypted FROM message_entries
        WHERE thread_id = $1 AND direction = 'out' AND deleted_at IS NULL AND sent_at >= $2
          AND NOT EXISTS (SELECT 1 FROM message_sends s WHERE s.entry_id = message_entries.id)
        ORDER BY sent_at LIMIT 50`,
      [send.thread_id, new Date(send.created_at.getTime() - 60_000)],
    );
    const match = entries.rows.find((e) => {
      const { text } = JSON.parse(decryptField(keys, e.content_encrypted, `message_entries/${e.id}`)) as { text: string };
      return textDigest(keys, text) === send.text_digest;
    });
    await client.query(
      match
        ? `UPDATE message_sends SET status = 'sent', entry_id = $2, error_code = NULL, done_at = now() WHERE id = $1`
        : `UPDATE message_sends SET status = 'failed', done_at = now() WHERE id = $1`,
      match ? [id, match.id] : [id],
    );
    await emitEvent(client, { type: "messages.send_changed", actor, payload: { status: match ? "sent" : "failed" } });
    return (await sendView(client, keys, id))!;
  });
}

/** Un nouvel essai, seulement après un échec (une issue incertaine se vérifie d'abord) ; le droit est revérifié. */
export async function retryMessageSend(db: Queryable, keys: Keyring, input: z.input<typeof sendIdInput>, actor: Actor, now = new Date()) {
  const { id } = sendIdInput.parse(input);
  return withTransaction(db, async (client) => {
    const row = (
      await client.query<{ thread_id: string; status: SendStatus }>(
        `SELECT thread_id, status FROM message_sends WHERE id = $1 FOR UPDATE`,
        [id],
      )
    ).rows[0];
    if (!row) throw new AppError("NOT_FOUND");
    if (row.status !== "failed")
      throw new AppError("CONFLICT", row.status === "uncertain" ? "Vérifie d'abord l'historique." : "Rien à réessayer.");
    const capability = await sendCapability(client, `thread/${row.thread_id}`, now);
    if (!capability.available) throw new AppError("FORBIDDEN", capability.reason ?? "Envoi impossible d'ici.");
    await client.query(`UPDATE message_sends SET status = 'pending', error_code = NULL, claimed_at = NULL, done_at = NULL WHERE id = $1`, [
      id,
    ]);
    await emitEvent(client, { type: "messages.send_changed", actor, payload: { status: "pending" } });
    return (await sendView(client, keys, id))!;
  });
}

/** Annuler un envoi pas encore pris par le Mac, ou abandonner un échec : le texte revient dans le brouillon. */
export async function withdrawMessageSend(db: Queryable, keys: Keyring, input: z.input<typeof sendIdInput>, actor: Actor) {
  const { id } = sendIdInput.parse(input);
  return withTransaction(db, async (client) => {
    const row = (
      await client.query<{ thread_id: string; sub_thread: string; status: SendStatus }>(
        `SELECT thread_id, sub_thread, status FROM message_sends WHERE id = $1 FOR UPDATE`,
        [id],
      )
    ).rows[0];
    if (!row) throw new AppError("NOT_FOUND");
    if (row.status !== "pending" && row.status !== "failed") throw new AppError("CONFLICT", "Cet envoi est déjà parti ou en cours.");
    const view = (await sendView(client, keys, id))!;
    await client.query(`UPDATE message_sends SET status = 'cancelled', done_at = now() WHERE id = $1`, [id]);
    const key = `thread/${row.thread_id}`;
    const draft = (
      await client.query<{ id: string; content_encrypted: string; revision: number }>(
        `SELECT id, content_encrypted, revision FROM message_drafts WHERE owner = 'owner' AND conversation_key = $1 AND sub_thread = $2 FOR UPDATE`,
        [key, row.sub_thread],
      )
    ).rows[0];
    // Un brouillon commencé entre-temps n'est pas écrasé : le texte repris s'ajoute devant lui.
    const before = draft ? (JSON.parse(decryptField(keys, draft.content_encrypted, `message_drafts/${draft.id}`)) as StoredDraft).text : "";
    const text = before.trim() ? `${view.text}\n\n${before}` : view.text;
    const draftId = draft?.id ?? randomUUID();
    const content = encryptField(keys, JSON.stringify({ text } satisfies StoredDraft), `message_drafts/${draftId}`);
    if (draft)
      await client.query(`UPDATE message_drafts SET content_encrypted = $2, revision = revision + 1 WHERE id = $1`, [draftId, content]);
    else
      await client.query(
        `INSERT INTO message_drafts (id, conversation_key, thread_id, sub_thread, content_encrypted) VALUES ($1, $2, $3, $4, $5)`,
        [draftId, key, row.thread_id, row.sub_thread, content],
      );
    await emitEvent(client, { type: "messages.send_changed", actor, payload: { status: "cancelled" } });
    return { withdrawn: true };
  });
}

// ── Relève du Mac : prendre les envois, dire ce qui est parti ───────────────────────────────────

export type PendingSend = { id: string; platform: string; chat: string; text: string };

/**
 * Les envois à faire, pris d'un coup (`claimed`) : une seconde demande de l'agent ne les rend plus, donc un envoi ne
 * part jamais deux fois par cette voie. Le texte et l'identifiant natif ne sont rendus qu'au jeton « Messages ».
 * Un envoi dont le réseau n'est plus déclaré « envoi testé » attend.
 */
export async function claimPendingSends(db: Queryable, keys: Keyring, limit = 20, now = new Date()): Promise<PendingSend[]> {
  return withTransaction(db, async (client) => {
    await expireClaims(client, now);
    const relay = await relayOverview(client, now);
    const allowed = (relay.report?.accounts ?? []).filter((a) => a.send && a.state === "ok").map((a) => a.platform);
    if (relay.state !== "fresh" || !allowed.length) return [];
    const rows = (
      await client.query<{
        id: string;
        thread_id: string;
        platform: string;
        native_ref_encrypted: string | null;
        content_encrypted: string;
      }>(
        `UPDATE message_sends s SET status = 'claimed', claimed_at = $3, attempts = attempts + 1
          FROM message_threads t JOIN message_accounts a ON a.id = t.account_id
         WHERE s.id IN (
                 SELECT s2.id FROM message_sends s2 JOIN message_threads t2 ON t2.id = s2.thread_id JOIN message_accounts a2 ON a2.id = t2.account_id
                  WHERE s2.status = 'pending' AND a2.source = 'beeper' AND a2.platform = ANY($2) AND t2.excluded_at IS NULL
                  ORDER BY s2.created_at LIMIT $1 FOR UPDATE OF s2 SKIP LOCKED)
           AND t.id = s.thread_id
        RETURNING s.id, s.thread_id, a.platform, t.native_ref_encrypted, s.content_encrypted`,
        [Math.min(Math.max(limit, 1), 100), allowed, now],
      )
    ).rows;
    const out: PendingSend[] = [];
    for (const row of rows) {
      if (!row.native_ref_encrypted) {
        await client.query(`UPDATE message_sends SET status = 'failed', error_code = 'introuvable', done_at = now() WHERE id = $1`, [
          row.id,
        ]);
        continue;
      }
      out.push({
        id: row.id,
        platform: row.platform,
        chat: decryptField(keys, row.native_ref_encrypted, `message_threads/${row.thread_id}/native`),
        text: (JSON.parse(decryptField(keys, row.content_encrypted, `message_sends/${row.id}`)) as { text: string }).text,
      });
    }
    return out;
  });
}

export const sendResultsInput = z.strictObject({
  results: z
    .array(
      z.strictObject({
        id: z.uuid(),
        /** `sent` : parti, avec l'identifiant natif du message ; `failed` : pas parti ; `uncertain` : on ne sait pas. */
        outcome: z.enum(["sent", "failed", "uncertain"]),
        nativeId: z.string().min(1).max(500).optional(),
        error: z.enum(["indisponible", "refuse", "introuvable", "delai", "autre"]).optional(),
      }),
    )
    .max(100),
});

export async function recordSendResults(db: Queryable, keys: Keyring, input: z.input<typeof sendResultsInput>, actor: Actor) {
  const data = sendResultsInput.parse(input);
  return withTransaction(db, async (client) => {
    let recorded = 0;
    for (const r of data.results) {
      const nativeKey = r.outcome === "sent" && r.nativeId ? keyedDigest(keys, r.nativeId, ENTRY_CONTEXT) : null;
      const updated = await client.query<{ thread_id: string }>(
        `UPDATE message_sends SET status = $2, native_key = coalesce($3, native_key), error_code = $4, done_at = now()
          WHERE id = $1 AND status IN ('claimed', 'uncertain') RETURNING thread_id`,
        [r.id, r.outcome, nativeKey, r.outcome === "sent" ? null : (r.error ?? (r.outcome === "uncertain" ? "delai" : "autre"))],
      );
      const row = updated.rows[0];
      if (!row) continue;
      recorded++;
      // L'écho du message est peut-être déjà arrivé par la relève : la bulle locale le rejoint.
      if (nativeKey)
        await client.query(
          `UPDATE message_sends SET entry_id = e.id FROM message_entries e
            WHERE message_sends.id = $1 AND e.thread_id = $2 AND e.native_key = $3`,
          [r.id, row.thread_id, nativeKey],
        );
    }
    if (recorded) await emitEvent(client, { type: "messages.send_changed", actor, payload: { status: "reported" } });
    return { recorded };
  });
}

/**
 * Appelé quand la relève apporte un message envoyé par Alex : s'il correspond à un envoi de SYLAS (même identifiant
 * natif, ou même texte pour un envoi en cours ou à vérifier), l'envoi est confirmé et rejoint la bulle du fil.
 */
export async function reconcileOutgoingEntry(
  db: Queryable,
  keys: Keyring,
  threadId: string,
  entryId: string,
  nativeKey: string,
  text: string,
) {
  await db.query(
    `UPDATE message_sends SET entry_id = $2, status = 'sent', error_code = NULL, done_at = coalesce(done_at, now())
      WHERE id = (SELECT id FROM message_sends
                   WHERE thread_id = $1 AND entry_id IS NULL
                     AND (native_key = $3 OR (status IN ('claimed', 'uncertain') AND text_digest = $4))
                   ORDER BY (native_key = $3) DESC NULLS LAST, created_at LIMIT 1)`,
    [threadId, entryId, nativeKey, textDigest(keys, text)],
  );
}
