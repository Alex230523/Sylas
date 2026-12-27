import { z } from "zod";
import { ruledContext } from "./rules";
import { mailMaxAgeDays } from "./old-mails";
import { AppError } from "../../lib/errors";
import { withTransaction, type Pool, type Queryable } from "../../lib/db";
import { audit, type Actor } from "../../lib/audit/audit";
import { emitEvent } from "../../lib/events/events";
import { listContexts } from "../../lib/contexts/contexts";
import { notify } from "../../lib/notifications/notifications";
import { localDate } from "../../lib/time";
import { AiCallError, AiUnavailableError, callClaudeJson, type AiDeps } from "../../ai/gateway";
import {
  TRIAGE_PROMPT_VERSION,
  triageJsonSchema,
  triageResultSchema,
  triageSystemPrompt,
  triageUserContent,
  type TriageResult,
} from "../../ai/prompts/triage-mail";
import { PURPOSES } from "../../ai/models";
import { formatAddress } from "./addresses";
import { stripQuotedReply } from "./html";
import { MAIL_TYPES, type MailAddress, type MailType } from "./message";

/**
 * Tri des mails (automatisation « Tri des mails », ADR 0018) :
 *
 * 1. règles sans IA : un envoi de masse (liste de diffusion, Precedence: bulk)
 *    sans mot-clé de facture, commande, billet ou échéance est une newsletter ;
 * 2. sinon Claude Haiku, sans aucun outil, avec le prompt versionné de
 *    src/ai/prompts/triage-mail.ts : type, urgence, contexte, résumé,
 *    échéance, réponse attendue, colis, demande d'un utilisateur d'une app ;
 * 3. le résultat est rangé en une transaction : tri, résumé et contexte de
 *    l'élément, ce qui a été repéré (colis, demande d'un utilisateur d'une
 *    app), événement mail.triaged, alerte pour un mail critique.
 *
 * Le tri ne fait que CLASSER. Ce qui en découle (tâche, colis, ticket du
 * méga hub, rangement des newsletters) est fait par les règles du centre
 * d'automatisations (src/automations/builtin.ts), chacune avec son
 * interrupteur et son journal, en lisant l'événement mail.triaged.
 *
 * Une panne de l'IA ne perd rien : le mail reste « en attente » et repasse
 * plus tard (5 min, 30 min, 2 h, puis « échec », visible dans la boîte).
 */
export const TRIAGE_ACTOR = "automation:tri-des-mails" as const;
const RETRY_MINUTES = [5, 30, 120];

const WEEKDAYS = new Intl.DateTimeFormat("fr-BE", { weekday: "long", timeZone: "Europe/Brussels" });

/** Ce que le tri lit d'un mail (le tri lui-même et le jeu de test, avec les corrections d'Alex). */
const MAIL_FOR_PROMPT = `SELECT m.item_id, m.connector_id, c.label AS connector_label, c.context_id AS connector_context, m.from_address, m.from_name,
              m.to_addresses, m.cc_addresses, m.subject, m.body_text, m.snippet, m.received_at, m.list_unsubscribe, m.list_id,
              m.is_bulk, m.attachments, t.attempts, i.context_id
         FROM mail_triage t
         JOIN mail_messages m ON m.item_id = t.item_id
         JOIN items i ON i.id = t.item_id
         JOIN connectors c ON c.id = m.connector_id`;

type PendingMail = {
  item_id: string;
  connector_id: string;
  connector_label: string;
  connector_context: string | null;
  from_address: string | null;
  from_name: string | null;
  to_addresses: MailAddress[];
  cc_addresses: MailAddress[];
  subject: string;
  body_text: string | null;
  snippet: string;
  received_at: Date;
  list_unsubscribe: string | null;
  list_id: string | null;
  is_bulk: boolean;
  attachments: { filename: string }[];
  attempts: number;
  context_id: string | null;
};

const IMPORTANT_WORDS =
  /factur|invoice|re[çc]u|paiement|payment|commande|order|livraison|delivery|exp[ée]di|shipped|billet|ticket|r[ée]servation|booking|[ée]ch[ée]ance|rappel|urgent|avant le|deadline|inscription|convocation|rendez-vous/i;

/** Envoi de masse sans enjeu : newsletter sans appeler l'IA. */
export function isPlainNewsletter(mail: {
  list_unsubscribe: string | null;
  list_id: string | null;
  is_bulk: boolean;
  subject: string;
  snippet: string;
}): boolean {
  const bulk = Boolean(mail.list_id) || mail.is_bulk || Boolean(mail.list_unsubscribe);
  return bulk && !IMPORTANT_WORDS.test(`${mail.subject} ${mail.snippet}`);
}

export type TriageRunResult = { triaged: number; rules: number; failed: number; stoppedBecause: string | null };

/** Trie les mails en attente (les plus récents d'abord), `limit` au plus par passage. */
export async function triagePending(
  pool: Pool,
  deps: AiDeps,
  options: { limit?: number; now?: Date; signal?: AbortSignal } = {},
): Promise<TriageRunResult> {
  const now = options.now ?? new Date();
  // Un mail plus vieux que la limite d'âge ne vaut plus un appel à l'IA (demande d'Alex du 27/12/2026) : s'il
  // attendait encore son tri, il est écarté, avec la raison. Il reste lisible dans Mails, sans tri.
  const maxAge = await mailMaxAgeDays(pool);
  await pool.query(
    `UPDATE mail_triage t SET status = 'skipped', skip_reason = $2
       FROM mail_messages m
      WHERE m.item_id = t.item_id AND t.status = 'pending' AND m.received_at < $1::timestamptz - make_interval(days => $3)`,
    [now, `reçu il y a plus de ${maxAge} jours`, maxAge],
  );
  const pending = (
    await pool.query<PendingMail>(
      `${MAIL_FOR_PROMPT}
        WHERE t.status = 'pending' AND t.next_attempt_at <= $1
        ORDER BY m.received_at DESC
        LIMIT $2`,
      [now, Math.min(Math.max(options.limit ?? 20, 1), 100)],
    )
  ).rows;
  const result: TriageRunResult = { triaged: 0, rules: 0, failed: 0, stoppedBecause: null };
  if (!pending.length) return result;

  const contexts = (await listContexts(pool)).filter((c) => !c.archived_at).map((c) => ({ id: c.id, label: c.label }));
  const contextIds = contexts.map((c) => c.id);
  const system = triageSystemPrompt(contexts);
  const jsonSchema = triageJsonSchema(contextIds);
  const schema = triageResultSchema(contextIds);

  for (const mail of pending) {
    if (isPlainNewsletter(mail)) {
      await applyTriage(pool, mail, {
        method: "rules",
        model: null,
        result: {
          type: "newsletter",
          urgency: 1,
          context: mail.context_id,
          summary: mail.snippet.trim().slice(0, 160) || mail.subject.slice(0, 160) || "Newsletter",
          dueOn: null,
          dueReason: null,
          needsReply: false,
          parcel: null,
          appRequest: null,
        },
      });
      result.rules++;
      continue;
    }
    try {
      const { value } = await callClaudeJson(
        pool,
        deps,
        {
          purpose: "tri",
          system,
          messages: [{ role: "user", content: triageUserContent(toPromptInput(mail)) }],
          jsonSchema,
          maxTokens: 800,
          actor: TRIAGE_ACTOR,
          itemId: mail.item_id,
          signal: options.signal,
        },
        (raw) => schema.parse(raw),
      );
      await applyTriage(pool, mail, { method: "ai", model: PURPOSES.tri.model, result: value });
      result.triaged++;
    } catch (error) {
      if (error instanceof AiUnavailableError) {
        // Pas de clé ou plafond atteint : inutile d'insister pour les autres mails de ce passage.
        await pool.query(
          `UPDATE mail_triage SET next_attempt_at = $2::timestamptz + interval '30 minutes', last_error = $3
            WHERE status = 'pending' AND item_id = ANY($1::uuid[])`,
          [pending.map((p) => p.item_id), now, error.message.slice(0, 300)],
        );
        result.stoppedBecause = error.message;
        return result;
      }
      if (!(error instanceof AiCallError)) throw error;
      const attempts = mail.attempts + 1;
      await pool.query(
        `UPDATE mail_triage SET attempts = $2::int, last_error = $3,
           status = CASE WHEN $2::int > $4::int THEN 'failed' ELSE 'pending' END,
           next_attempt_at = $5::timestamptz + make_interval(mins => $6)
         WHERE item_id = $1 AND status = 'pending'`,
        [
          mail.item_id,
          attempts,
          error.message.slice(0, 300),
          RETRY_MINUTES.length,
          now,
          RETRY_MINUTES[Math.min(attempts, RETRY_MINUTES.length) - 1],
        ],
      );
      result.failed++;
    }
  }
  return result;
}

function list(addresses: MailAddress[]): string {
  return addresses.map(formatAddress).join(", ").slice(0, 500);
}

function toPromptInput(mail: PendingMail) {
  return {
    receivedAt: mail.received_at,
    receivedOn: localDate(mail.received_at),
    weekday: WEEKDAYS.format(mail.received_at),
    accountLabel: mail.connector_label,
    accountContextId: mail.connector_context,
    from: mail.from_address ? formatAddress({ name: mail.from_name, address: mail.from_address }) : "(inconnu)",
    to: list(mail.to_addresses),
    cc: list(mail.cc_addresses),
    subject: mail.subject,
    mailingList: Boolean(mail.list_id || mail.list_unsubscribe || mail.is_bulk),
    attachments: mail.attachments.map((a) => a.filename).slice(0, 10),
    body: stripQuotedReply(mail.body_text ?? mail.snippet),
  };
}

async function applyTriage(
  pool: Pool,
  mail: PendingMail,
  input: { method: "ai" | "rules"; model: string | null; result: TriageResult },
): Promise<void> {
  const { result } = input;
  await withTransaction(pool, async (client) => {
    // Le mail a pu être corrigé par Alex entre-temps : on ne touche plus à rien.
    const claimed = await client.query(
      `UPDATE mail_triage SET status = 'done', type = $2, urgency = $3, summary = $4, due_on = $5, due_reason = $6, needs_reply = $7,
         extracted = $8, method = $9, model = $10, prompt_version = $11, triaged_at = now(), last_error = NULL
       WHERE item_id = $1 AND status = 'pending'`,
      [
        mail.item_id,
        result.type,
        result.urgency,
        result.summary,
        result.dueOn,
        result.dueReason,
        result.needsReply,
        JSON.stringify({ parcel: result.parcel, appRequest: result.appRequest }),
        input.method,
        input.model,
        input.method === "ai" ? TRIAGE_PROMPT_VERSION : null,
      ],
    );
    if (!claimed.rowCount) return;
    // Un expéditeur relié à une casquette par Alex l'emporte sur la proposition de l'IA.
    const thread = (
      await client.query<{ key: string }>(`SELECT coalesce(thread_id, provider_id) AS key FROM mail_messages WHERE item_id = $1`, [
        mail.item_id,
      ])
    ).rows[0]!;
    const ruled = await ruledContext(client, { connectorId: mail.connector_id, threadKey: thread.key, address: mail.from_address });
    const contextId = ruled ?? result.context ?? mail.context_id;
    await client.query(`UPDATE items SET summary = $2, context_id = $3 WHERE id = $1`, [mail.item_id, result.summary, contextId]);
    await emitEvent(client, {
      type: "mail.triaged",
      actor: TRIAGE_ACTOR,
      itemId: mail.item_id,
      payload: {
        type: result.type,
        urgency: result.urgency,
        method: input.method,
        needsReply: result.needsReply,
        hasDue: Boolean(result.dueOn),
        parcel: result.type === "commande" && Boolean(result.parcel),
        appRequest: Boolean(result.appRequest),
      },
    });
    if (result.urgency === 4) {
      await notify(client, {
        level: "warning",
        title: "Un mail critique attend",
        href: `/mails/${mail.item_id}`,
        itemId: mail.item_id,
        source: TRIAGE_ACTOR,
        dedupeKey: `mail-critique-${mail.item_id}`,
      });
    }
  });
}

export const triageCorrectionSchema = z
  .object({
    type: z.enum(MAIL_TYPES).optional(),
    urgency: z.number().int().min(1).max(4).optional(),
    contextId: z
      .string()
      .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/)
      .nullable()
      .optional(),
    dueOn: z.iso.date().nullable().optional(),
  })
  .refine((v) => Object.values(v).some((x) => x !== undefined), "rien à corriger");

/**
 * Correction d'Alex (type, urgence, contexte, échéance) : elle est définitive
 * (l'IA ne repasse plus) et nourrit le jeu de test du tri (src/ai/eval).
 */
export async function correctTriage(
  db: Queryable,
  itemId: string,
  patch: z.input<typeof triageCorrectionSchema>,
  actor: Actor,
): Promise<void> {
  const data = triageCorrectionSchema.parse(patch);
  await withTransaction(db, async (client) => {
    const current = (
      await client.query<{
        type: MailType | null;
        urgency: number | null;
        due_on: string | null;
        needs_reply: boolean | null;
        summary: string | null;
        extracted: { parcel?: unknown; appRequest?: unknown };
      }>(`SELECT type, urgency, due_on, needs_reply, summary, extracted FROM mail_triage WHERE item_id = $1 FOR UPDATE`, [itemId])
    ).rows[0];
    if (!current) throw new AppError("NOT_FOUND");
    const type = data.type ?? current.type ?? "info";
    const urgency = data.urgency ?? current.urgency ?? 2;
    await client.query(
      `UPDATE mail_triage SET status = 'done', type = $2, urgency = $3, due_on = $4, method = 'owner',
         needs_reply = coalesce(needs_reply, false), corrected_at = now(), triaged_at = coalesce(triaged_at, now()), last_error = NULL
       WHERE item_id = $1`,
      [itemId, type, urgency, data.dueOn === undefined ? current.due_on : data.dueOn],
    );
    if (data.contextId !== undefined) await client.query(`UPDATE items SET context_id = $2 WHERE id = $1`, [itemId, data.contextId]);
    await emitEvent(client, {
      type: "mail.triaged",
      actor,
      itemId,
      payload: {
        type,
        urgency,
        method: "owner",
        needsReply: current.needs_reply ?? false,
        hasDue: Boolean(data.dueOn === undefined ? current.due_on : data.dueOn),
        parcel: type === "commande" && Boolean(current.extracted.parcel),
        appRequest: Boolean(current.extracted.appRequest),
      },
    });
    await audit(client, { actor, action: "mail.triage_corrected", target: itemId, details: { fields: Object.keys(data) } });
  });
}

export type CorrectedMail = {
  itemId: string;
  input: ReturnType<typeof toPromptInput>;
  expected: { type: MailType; urgency: number; context: string | null; dueOn: string | null };
};

/**
 * Mails dont Alex a corrigé le tri, les plus récents d'abord : ils deviennent
 * des cas du jeu de test (`npm run ai:eval -- --avec-corrections`), lus dans
 * SA base au moment de l'évaluation et jamais copiés ailleurs.
 */
export async function correctedMailsForEval(db: Queryable, limit = 200): Promise<CorrectedMail[]> {
  const rows = (
    await db.query<PendingMail & { type: MailType; urgency: number; due_on: string | null }>(
      `${MAIL_FOR_PROMPT.replace("SELECT ", "SELECT t.type, t.urgency, t.due_on::text, ")}
        WHERE t.corrected_at IS NOT NULL AND t.type IS NOT NULL
        ORDER BY t.corrected_at DESC
        LIMIT $1`,
      [Math.min(Math.max(limit, 1), 1000)],
    )
  ).rows;
  return rows.map((row) => ({
    itemId: row.item_id,
    input: toPromptInput(row),
    expected: { type: row.type, urgency: row.urgency, context: row.context_id, dueOn: row.due_on },
  }));
}

/** Remet un mail « en échec » ou « ignoré » dans la file du tri (bouton « Trier avec l'IA »). */
export async function requeueTriage(db: Queryable, itemId: string, actor: Actor): Promise<void> {
  await withTransaction(db, async (client) => {
    const result = await client.query(
      `UPDATE mail_triage SET status = 'pending', attempts = 0, next_attempt_at = now(), skip_reason = NULL, last_error = NULL
        WHERE item_id = $1 AND status IN ('failed', 'skipped') AND corrected_at IS NULL`,
      [itemId],
    );
    if (!result.rowCount) throw new AppError("CONFLICT", "ce mail est déjà trié ou en attente");
    await emitEvent(client, { type: "item.updated", actor, itemId, payload: { fields: ["triage"] } });
  });
}
