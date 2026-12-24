import type { Queryable } from "../../lib/db";
import { SNOOZED } from "./conversations";
import { senderLabel } from "./message";
import { senderWeights } from "./sender-weight";

/**
 * Les mails qui demandent quelque chose à Alex (Communication V7, étape 10B, 12.4), chacun UNE fois avec tous ses
 * motifs. Lecture seule : un aperçu dans Aujourd'hui ne marque rien lu.
 */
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

/** L'ordre : échéance dépassée ou d'aujourd'hui d'abord, puis urgence du tri et motifs, puis le plus ancien. */
export function attentionScore(m: Pick<MailAttention, "reasons" | "dueOn" | "urgency" | "relation">, today: string): number {
  const late = m.dueOn && m.dueOn <= today ? 100 : 0;
  return late + m.urgency * 10 + m.reasons.reduce((n, r) => n + WEIGHT[r], 0) + (m.relation ? 12 : 0);
}

export async function mailsNeedingAttention(db: Queryable, today: string, limit = 40): Promise<MailAttention[]> {
  const rows = (
    await db.query<{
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
    }>(
      `SELECT * FROM (
         SELECT DISTINCT ON (m.connector_id, coalesce(m.thread_id, m.provider_id))
                m.item_id, m.connector_id || ':' || coalesce(m.thread_id, m.provider_id) AS thread_key, m.subject, m.from_address, m.from_name,
                i.context_id, m.received_at, t.due_on::text, t.urgency,
                -- Demandé par le tri, et pas déjà répondu dans le même fil.
                (coalesce(t.needs_reply, false) AND NOT EXISTS (SELECT 1 FROM mail_messages o WHERE o.connector_id = m.connector_id
                    AND o.thread_id = m.thread_id AND o.folder = 'sent' AND o.received_at > m.received_at)) AS reply,
                (t.due_on IS NOT NULL AND t.due_on <= $1::date + 14) AS due,
                coalesce(t.type = 'facture', false) AS bill,
                (coalesce(t.type, '') NOT IN ('newsletter', 'facture', 'commande') AND NOT m.is_bulk AND NOT m.is_read
                    AND (m.attachments @> '[{"mimeType": "text/calendar"}]'
                         OR m.subject ~* '(invitation|rendez-vous|rdv|r[ée]union|meeting|afspraak|disponibilit)')) AS meeting,
                (coalesce(t.type = 'action', false) OR (coalesce(t.urgency, 0) >= 3 AND coalesce(t.type, '') <> 'newsletter')) AS action,
                (m.is_starred AND NOT m.is_read) AS important,
                (NOT m.is_read AND NOT m.is_bulk AND coalesce(t.type, '') NOT IN ('newsletter', 'commande') AND EXISTS (
                    SELECT 1 FROM jsonb_array_elements(m.attachments) a
                     WHERE NOT coalesce((a->>'inline')::boolean, false) AND (a->>'mimeType' = 'application/pdf' OR a->>'filename' ~* '\\.(pdf|docx?)$'))) AS document
           FROM mail_messages m JOIN items i ON i.id = m.item_id AND i.archived_at IS NULL
           LEFT JOIN mail_triage t ON t.item_id = m.item_id
          WHERE m.folder = 'inbox' AND m.handled_at IS NULL AND m.removed_remotely_at IS NULL AND NOT ${SNOOZED}
          ORDER BY m.connector_id, coalesce(m.thread_id, m.provider_id), m.received_at DESC
       ) x WHERE reply OR due OR bill OR meeting OR action OR important OR document
       ORDER BY received_at DESC LIMIT 300`,
      [today],
    )
  ).rows;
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
    .sort((a, b) => attentionScore(b, today) - attentionScore(a, today) || a.receivedAt.getTime() - b.receivedAt.getTime())
    .slice(0, limit);
}
