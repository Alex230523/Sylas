import type { Queryable } from "../../lib/db";
import { addDays, daysBetween, localDate, TIME_ZONE } from "../../lib/time";
import { SNOOZED } from "./conversations";
import { senderLabel } from "./message";
import { mailMaxAgeDays, OLD_MAIL_CUTOFF } from "./old-mails";
import { senderWeights } from "./sender-weight";

/**
 * Les mails qui demandent quelque chose à Alex (Communication V7, étape 10B, 12.4), chacun UNE fois avec tous ses
 * motifs. Lecture seule : un aperçu dans Aujourd'hui ne marque rien lu.
 *
 * Contre le bruit des vieux mails (demande d'Alex du 27/12/2026) :
 * - un mail plus vieux que la limite d'âge (`old-mails.ts`, 250 jours par défaut) n'est plus proposé ;
 * - une échéance dépassée depuis plus de `STALE_DUE_DAYS` jours n'est plus un motif et ne fait plus passer devant ;
 * - à égalité, le plus récent passe devant (avant : le plus ancien) ;
 * - un envoi automatique ou en masse n'« attend » pas de réponse. Il peut encore remonter pour une facture, une
 *   échéance ou une action relevées par le tri : beaucoup de vraies factures sont des envois automatiques.
 *
 * Et pour que l'ordre suive ce qui compte (même jour, « do it » d'Alex) :
 * - les deux motifs DEVINÉS sans le tri — « rendez-vous » (un mot de l'objet, une invitation jointe) et « document »
 *   (un PDF joint) — ne valent que pour un mail de moins de `GUESSED_REASON_DAYS` jours, ou d'une conversation où
 *   Alex a déjà écrit. C'étaient eux qui faisaient remonter de vieux mails jamais triés ;
 * - un mail qui traîne descend : passé `AGE_GRACE_DAYS` jours, il perd `AGE_POINTS_PER_WEEK` points par semaine,
 *   `AGE_MAX_POINTS` au plus : une réponse attendue ancienne reste devant un simple document d'hier. Il n'est jamais caché pour autant, et une échéance
 *   d'aujourd'hui ou dépassée depuis peu passe toujours devant.
 */
export const STALE_DUE_DAYS = 30;
export const GUESSED_REASON_DAYS = 30;
export const AGE_GRACE_DAYS = 14;
export const AGE_POINTS_PER_WEEK = 2;
export const AGE_MAX_POINTS = 20;

/** Ce qu'un mail perd à traîner : rien pendant deux semaines, puis deux points par semaine entamée, vingt au plus. */
export function agePenalty(ageDays: number): number {
  if (ageDays <= AGE_GRACE_DAYS) return 0;
  return Math.min(AGE_MAX_POINTS, Math.ceil((ageDays - AGE_GRACE_DAYS) / 7) * AGE_POINTS_PER_WEEK);
}
export const ATTENTION_REASONS = ["reply", "due", "bill", "meeting", "action", "important", "document"] as const;
export type AttentionReason = (typeof ATTENTION_REASONS)[number];

export type MailAttention = {
  id: string;
  threadKey: string;
  title: string;
  from: string;
  fromAddress: string | null;
  contextId: string | null;
  receivedAt: Date;
  dueOn: string | null;
  urgency: number;
  reasons: AttentionReason[];
  /** Contact favori, très proche, ou rôle dans le projet du mail (étape 11B) : pèse dans l'ordre, jamais un motif seul. */
  relation?: string | null;
};

/** Le poids de chaque motif, écrit une fois : l'écran explique l'ordre avec les mêmes règles. */
const WEIGHT: Record<AttentionReason, number> = { reply: 30, due: 25, bill: 20, meeting: 20, action: 15, important: 15, document: 5 };

/**
 * L'ordre : échéance d'aujourd'hui ou dépassée depuis peu d'abord, puis urgence du tri et motifs, moins ce que le
 * mail perd à traîner, puis le plus récent. Sans `receivedAt`, l'âge ne compte pas.
 */
export function attentionScore(
  m: Pick<MailAttention, "reasons" | "dueOn" | "urgency" | "relation"> & { receivedAt?: Date },
  today: string,
): number {
  const late = m.dueOn && m.dueOn <= today && m.dueOn >= addDays(today, -STALE_DUE_DAYS) ? 100 : 0;
  const age = m.receivedAt ? agePenalty(daysBetween(localDate(m.receivedAt), today)) : 0;
  return late + m.urgency * 10 + m.reasons.reduce((n, r) => n + WEIGHT[r], 0) + (m.relation ? 12 : 0) - age;
}

/** Un motif deviné ne vaut que pour un mail récent, ou d'une conversation où Alex a déjà écrit. */
const RECENT_OR_ANSWERED = `(m.received_at >= (($1::date - ${GUESSED_REASON_DAYS})::timestamp AT TIME ZONE '${TIME_ZONE}')
                    OR EXISTS (SELECT 1 FROM mail_messages w WHERE w.connector_id = m.connector_id AND w.thread_id = m.thread_id AND w.folder = 'sent'))`;

type AttentionRow = {
  item_id: string;
  thread_key: string;
  subject: string;
  from_address: string | null;
  from_name: string | null;
  context_id: string | null;
  received_at: Date;
  due_on: string | null;
  urgency: number | null;
  reply: boolean;
  due: boolean;
  bill: boolean;
  meeting: boolean;
  action: boolean;
  important: boolean;
  document: boolean;
};

/** `old` : les mails plus vieux que la limite d'âge (ceux qu'on ne montre plus), au lieu des autres. */
const attentionQuery = (old: boolean) => `SELECT * FROM (
         SELECT DISTINCT ON (m.connector_id, coalesce(m.thread_id, m.provider_id))
                m.item_id, m.connector_id || ':' || coalesce(m.thread_id, m.provider_id) AS thread_key, m.subject, m.from_address, m.from_name,
                i.context_id, m.received_at, t.due_on::text, t.urgency,
                -- Demandé par le tri, et pas déjà répondu dans le même fil.
                (coalesce(t.needs_reply, false) AND NOT m.is_bulk AND NOT EXISTS (SELECT 1 FROM mail_messages o WHERE o.connector_id = m.connector_id
                    AND o.thread_id = m.thread_id AND o.folder = 'sent' AND o.received_at > m.received_at)) AS reply,
                (t.due_on IS NOT NULL AND t.due_on <= $1::date + 14 AND t.due_on >= $1::date - ${STALE_DUE_DAYS}) AS due,
                coalesce(t.type = 'facture', false) AS bill,
                (coalesce(t.type, '') NOT IN ('newsletter', 'facture', 'commande') AND NOT m.is_bulk AND NOT m.is_read
                    AND ${RECENT_OR_ANSWERED}
                    AND (m.attachments @> '[{"mimeType": "text/calendar"}]'
                         OR m.subject ~* '(invitation|rendez-vous|rdv|r[ée]union|meeting|afspraak|disponibilit)')) AS meeting,
                (coalesce(t.type = 'action', false) OR (coalesce(t.urgency, 0) >= 3 AND coalesce(t.type, '') <> 'newsletter')) AS action,
                (m.is_starred AND NOT m.is_read) AS important,
                (NOT m.is_read AND NOT m.is_bulk AND coalesce(t.type, '') NOT IN ('newsletter', 'commande') AND ${RECENT_OR_ANSWERED} AND EXISTS (
                    SELECT 1 FROM jsonb_array_elements(m.attachments) a
                     WHERE NOT coalesce((a->>'inline')::boolean, false) AND (a->>'mimeType' = 'application/pdf' OR a->>'filename' ~* '\\.(pdf|docx?)$'))) AS document
           FROM mail_messages m JOIN items i ON i.id = m.item_id AND i.archived_at IS NULL
           LEFT JOIN mail_triage t ON t.item_id = m.item_id
          WHERE m.folder = 'inbox' AND m.handled_at IS NULL AND m.removed_remotely_at IS NULL AND NOT ${SNOOZED}
          ORDER BY m.connector_id, coalesce(m.thread_id, m.provider_id), m.received_at DESC
       ) x WHERE (reply OR due OR bill OR meeting OR action OR important OR document)
             AND received_at ${old ? "<" : ">="} ${OLD_MAIL_CUTOFF}
       ORDER BY received_at DESC LIMIT 300`;

export async function mailsNeedingAttention(db: Queryable, today: string, limit = 40): Promise<MailAttention[]> {
  const rows = (await db.query<AttentionRow>(attentionQuery(false), [today, await mailMaxAgeDays(db)])).rows;
  const weights = await senderWeights(
    db,
    rows.map((r) => ({ id: r.item_id, address: r.from_address, contextId: r.context_id })),
  );
  return rows
    .map((r): MailAttention => ({
      id: r.item_id,
      threadKey: r.thread_key,
      title: r.subject.trim() || "(sans objet)",
      from: senderLabel(r.from_address ? { name: r.from_name, address: r.from_address } : null),
      fromAddress: r.from_address,
      contextId: r.context_id,
      receivedAt: r.received_at,
      dueOn: r.due_on,
      urgency: r.urgency ?? 1,
      reasons: ATTENTION_REASONS.filter((k) => r[k]),
      relation: weights.get(r.item_id)?.label ?? null,
    }))
    .sort((a, b) => attentionScore(b, today) - attentionScore(a, today) || b.receivedAt.getTime() - a.receivedAt.getTime())
    .slice(0, limit);
}

/**
 * Ce que la limite d'âge écarte : les conversations qui auraient un motif mais sont trop vieilles. Aujourd'hui en
 * dit le nombre, pour qu'une vraie vieille facture ne disparaisse pas en silence. 300 au plus (`capped`).
 */
export async function oldMailsNotShown(db: Queryable, today: string): Promise<{ count: number; capped: boolean; days: number }> {
  const days = await mailMaxAgeDays(db);
  const count = (await db.query(attentionQuery(true), [today, days])).rowCount ?? 0;
  return { count, capped: count >= 300, days };
}
