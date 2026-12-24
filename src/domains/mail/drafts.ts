import { z } from "zod";
import { AppError } from "../../lib/errors";
import { withTransaction, type Pool, type Queryable } from "../../lib/db";
import { audit, type Actor } from "../../lib/audit/audit";
import { emitEvent } from "../../lib/events/events";
import { localDate } from "../../lib/time";
import { responseText } from "../../ai/claude";
import { callClaude, type AiDeps } from "../../ai/gateway";
import { DRAFT_SYSTEM, draftUserContent } from "../../ai/prompts/draft-reply";
import { formatAddress } from "./addresses";
import { stripQuotedReply } from "./html";
import { replySubject, newMessageId } from "./mime";
import type { MailAddress } from "./message";
import { composeDocSchema, docFromText, type ComposeDoc, type Run } from "./compose-doc";
import { recordVersion } from "./draft-versions";

/** Le texte d'un brouillon de réponse tel qu'une version le garde (document, sinon texte en paragraphes). */
async function draftContent(db: Queryable, draftId: string) {
  const row = (
    await db.query<{ subject: string; body: string; document: unknown; signature_body: string | null; signature_runs: Run[] | null }>(
      `SELECT subject, body, document, signature_body, signature_runs FROM mail_drafts WHERE id = $1`,
      [draftId],
    )
  ).rows[0]!;
  let n = 0;
  const document: ComposeDoc = row.document ? composeDocSchema.parse(row.document) : docFromText(row.body, () => `p-${++n}`);
  return { subject: row.subject, document, signatureBody: row.signature_body, signatureRuns: row.signature_runs, empty: !row.body.trim() };
}

/**
 * Réponses aux mails : brouillon proposé par Claude (à la demande d'Alex) ou
 * écrit par Alex, puis envoi SEULEMENT quand Alex clique « Envoyer » : la
 * réponse passe alors dans la boîte d'envoi (mail_outbox), traitée par le
 * connecteur du compte (ADR 0018). Un mail n'a qu'un brouillon ouvert à la fois.
 */
export type Draft = {
  id: string;
  mailItemId: string;
  status: "draft" | "queued" | "sent" | "failed" | "discarded";
  to: MailAddress[];
  cc: MailAddress[];
  subject: string;
  body: string;
  aiGenerated: boolean;
  editedByOwner: boolean;
  /** « Suivre la réponse » : tâche en attente et relance proposée après 5 jours sans réponse. */
  followUp: boolean;
  updatedAt: Date;
  sentAt: Date | null;
  lastError: string | null;
};

type DraftRow = {
  id: string;
  mail_item_id: string;
  status: Draft["status"];
  to_addresses: MailAddress[];
  cc_addresses: MailAddress[];
  subject: string;
  body: string;
  ai_generated: boolean;
  edited_by_owner: boolean;
  follow_up: boolean;
  updated_at: Date;
  sent_at: Date | null;
  last_error: string | null;
};

const COLUMNS = `id, mail_item_id, status, to_addresses, cc_addresses, subject, body, ai_generated, edited_by_owner, follow_up, updated_at,
  sent_at, last_error`;

function toDraft(row: DraftRow): Draft {
  return {
    id: row.id,
    mailItemId: row.mail_item_id,
    status: row.status,
    to: row.to_addresses,
    cc: row.cc_addresses,
    subject: row.subject,
    body: row.body,
    aiGenerated: row.ai_generated,
    editedByOwner: row.edited_by_owner,
    followUp: row.follow_up,
    updatedAt: row.updated_at,
    sentAt: row.sent_at,
    lastError: row.last_error,
  };
}

/** Brouillon ouvert (à relire, en cours d'envoi ou en échec) d'un mail, s'il existe. */
export async function getOpenDraft(db: Queryable, mailItemId: string): Promise<Draft | null> {
  const row = (
    await db.query<DraftRow>(`SELECT ${COLUMNS} FROM mail_drafts WHERE mail_item_id = $1 AND status IN ('draft', 'queued', 'failed')`, [
      mailItemId,
    ])
  ).rows[0];
  return row ? toDraft(row) : null;
}

type Original = {
  connector_id: string;
  account_label: string;
  account_address: string;
  from_address: string | null;
  from_name: string | null;
  reply_to: MailAddress[];
  subject: string;
  body_text: string | null;
  snippet: string;
  received_at: Date;
  folder: string;
};

async function loadOriginal(db: Queryable, mailItemId: string): Promise<Original> {
  if (!z.uuid().safeParse(mailItemId).success) throw new AppError("NOT_FOUND");
  const row = (
    await db.query<Original>(
      `SELECT m.connector_id, c.label AS account_label, c.config->>'address' AS account_address, m.from_address, m.from_name,
              m.reply_to, m.subject, m.body_text, m.snippet, m.received_at, m.folder
         FROM mail_messages m JOIN connectors c ON c.id = m.connector_id
        WHERE m.item_id = $1`,
      [mailItemId],
    )
  ).rows[0];
  if (!row) throw new AppError("NOT_FOUND");
  return row;
}

/** Destinataire par défaut d'une réponse : « Répondre à » s'il existe, sinon l'expéditeur. */
function defaultRecipients(original: Original): MailAddress[] {
  if (original.reply_to.length) return original.reply_to;
  return original.from_address ? [{ name: original.from_name, address: original.from_address }] : [];
}

/** Claude propose un brouillon (Sonnet) ; il remplace un brouillon ouvert non modifié par Alex. */
export async function proposeReply(
  pool: Pool,
  deps: AiDeps,
  mailItemId: string,
  options: { instruction?: string | null; actor: Actor; signal?: AbortSignal },
): Promise<Draft> {
  const original = await loadOriginal(pool, mailItemId);
  const open = await getOpenDraft(pool, mailItemId);
  if (open?.status === "queued") throw new AppError("CONFLICT", "la réponse est déjà en cours d'envoi");
  if (open?.editedByOwner) throw new AppError("CONFLICT", "un brouillon modifié par toi existe déjà : supprime-le d'abord");
  const result = await callClaude(pool, deps, {
    purpose: "brouillon",
    system: DRAFT_SYSTEM,
    messages: [
      {
        role: "user",
        content: draftUserContent({
          accountLabel: original.account_label,
          ownAddress: original.account_address,
          receivedOn: localDate(original.received_at),
          from: original.from_address ? formatAddress({ name: original.from_name, address: original.from_address }) : "(inconnu)",
          subject: original.subject,
          body: stripQuotedReply(original.body_text ?? original.snippet),
          instruction: options.instruction ?? null,
        }),
      },
    ],
    maxTokens: 1500,
    actor: options.actor,
    itemId: mailItemId,
    signal: options.signal,
  });
  const body = responseText(result.response).slice(0, 50_000);
  if (!body) throw new AppError("UNAVAILABLE", "Claude n'a pas proposé de texte");
  return withTransaction(pool, async (client) => {
    // Le texte d'origine est gardé avant la première opération de l'IA (V7 11.4).
    if (open) {
      const before = await draftContent(client, open.id);
      const hasOriginal = (await client.query(`SELECT 1 FROM mail_draft_versions WHERE draft_id = $1 AND origin = 'original'`, [open.id]))
        .rowCount;
      if (!before.empty && !hasOriginal) await recordVersion(client, open.id, "original", before, "Texte d'origine, avant l'IA");
    }
    const row = open
      ? (
          await client.query<DraftRow>(
            // Le texte proposé remplace le document de la fenêtre de rédaction (révision suivante : une fenêtre ouverte le voit).
            `UPDATE mail_drafts SET body = $2, document = NULL, revision = revision + 1, ai_generated = true, status = 'draft', last_error = NULL
              WHERE id = $1 RETURNING ${COLUMNS}`,
            [open.id, body],
          )
        ).rows[0]!
      : (
          await client.query<DraftRow>(
            `INSERT INTO mail_drafts (mail_item_id, to_addresses, subject, body, ai_generated, message_id_header)
             VALUES ($1, $2, $3, $4, true, $5) RETURNING ${COLUMNS}`,
            [
              mailItemId,
              JSON.stringify(defaultRecipients(original)),
              replySubject(original.subject),
              body,
              newMessageId(original.account_address),
            ],
          )
        ).rows[0]!;
    await recordVersion(client, row.id, "ai", await draftContent(client, row.id), "Brouillon proposé par l'IA");
    await emitEvent(client, { type: "item.updated", actor: options.actor, itemId: mailItemId, payload: { fields: ["draft"] } });
    return toDraft(row);
  });
}

const addressSchema = z.object({ name: z.string().trim().max(200).nullable().default(null), address: z.email().max(320) });

export const draftInputSchema = z.object({
  to: z.array(addressSchema).min(1, "au moins un destinataire").max(20),
  cc: z.array(addressSchema).max(20).default([]),
  subject: z.string().trim().min(1).max(500),
  body: z.string().trim().min(1, "le message est vide").max(50_000),
  followUp: z.boolean().default(false),
});

/** Alex écrit ou corrige le brouillon. */
export async function saveDraft(db: Queryable, mailItemId: string, input: z.input<typeof draftInputSchema>, actor: Actor): Promise<Draft> {
  const data = draftInputSchema.parse(input);
  const original = await loadOriginal(db, mailItemId);
  return withTransaction(db, async (client) => {
    const open = (
      await client.query<{ id: string; status: string }>(
        `SELECT id, status FROM mail_drafts WHERE mail_item_id = $1 AND status IN ('draft', 'queued', 'failed') FOR UPDATE`,
        [mailItemId],
      )
    ).rows[0];
    if (open?.status === "queued") throw new AppError("CONFLICT", "la réponse est déjà en cours d'envoi");
    const values = [JSON.stringify(data.to), JSON.stringify(data.cc), data.subject, data.body, data.followUp];
    const row = open
      ? (
          await client.query<DraftRow>(
            // « Modifié par Alex » seulement si le texte, l'objet ou les destinataires ont changé.
            `UPDATE mail_drafts SET
               edited_by_owner = edited_by_owner OR to_addresses <> $2::jsonb OR cc_addresses <> $3::jsonb OR subject <> $4 OR body <> $5,
               to_addresses = $2, cc_addresses = $3, subject = $4, body = $5, follow_up = $6, status = 'draft', last_error = NULL,
               -- Écrit en texte : le document de la fenêtre de rédaction ne vaut plus (révision suivante).
               document = NULL, revision = revision + 1
             WHERE id = $1 RETURNING ${COLUMNS}`,
            [open.id, ...values],
          )
        ).rows[0]!
      : (
          await client.query<DraftRow>(
            `INSERT INTO mail_drafts (mail_item_id, to_addresses, cc_addresses, subject, body, follow_up, edited_by_owner, message_id_header)
             VALUES ($1, $2, $3, $4, $5, $6, true, $7) RETURNING ${COLUMNS}`,
            [mailItemId, ...values, newMessageId(original.account_address)],
          )
        ).rows[0]!;
    await recordVersion(client, row.id, "manual", await draftContent(client, row.id));
    await emitEvent(client, { type: "item.updated", actor, itemId: mailItemId, payload: { fields: ["draft"] } });
    return toDraft(row);
  });
}

/**
 * « Envoyer » : le brouillon passe dans la boîte d'envoi du compte, avec le
 * texte qu'Alex a sous les yeux (enregistré dans la même transaction).
 */
export async function queueReply(
  db: Queryable,
  mailItemId: string,
  input: z.input<typeof draftInputSchema>,
  actor: Actor,
  meta: { ipAddress?: string | null; userAgent?: string | null } = {},
): Promise<Draft> {
  return withTransaction(db, async (client) => {
    const draft = await saveDraft(client, mailItemId, input, actor);
    const original = await loadOriginal(client, mailItemId);
    await client.query(`UPDATE mail_drafts SET status = 'queued', queued_at = now() WHERE id = $1`, [draft.id]);
    await client.query(`INSERT INTO mail_outbox (connector_id, operation, draft_id, mail_item_id) VALUES ($1, 'send', $2, $3)`, [
      original.connector_id,
      draft.id,
      mailItemId,
    ]);
    await emitEvent(client, {
      type: "mail.reply_queued",
      actor,
      itemId: mailItemId,
      payload: { connectorId: original.connector_id, aiGenerated: draft.aiGenerated },
    });
    // Ni destinataires ni texte dans l'audit : seulement le fait.
    await audit(client, {
      actor,
      action: "mail.reply_queued",
      target: mailItemId,
      details: { connectorId: original.connector_id, aiGenerated: draft.aiGenerated, recipients: draft.to.length + draft.cc.length },
      ...meta,
    });
    return { ...draft, status: "queued" };
  });
}

export async function discardDraft(db: Queryable, mailItemId: string, actor: Actor): Promise<void> {
  await withTransaction(db, async (client) => {
    const result = await client.query<{ id: string }>(
      `UPDATE mail_drafts SET status = 'discarded' WHERE mail_item_id = $1 AND status IN ('draft', 'failed') RETURNING id`,
      [mailItemId],
    );
    if (!result.rowCount) throw new AppError("NOT_FOUND", "aucun brouillon à supprimer");
    // Un brouillon supprimé n'emporte ni versions ni pièces : elles partent avec lui.
    const ids = result.rows.map((r) => r.id);
    await client.query(`DELETE FROM mail_draft_versions WHERE draft_id = ANY($1)`, [ids]);
    await client.query(`DELETE FROM mail_draft_attachments WHERE draft_id = ANY($1)`, [ids]);
    await emitEvent(client, { type: "item.updated", actor, itemId: mailItemId, payload: { fields: ["draft"] } });
  });
}
