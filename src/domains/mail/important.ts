import { z } from "zod";
import type { Actor } from "../../lib/audit/audit";
import { withTransaction, type Queryable } from "../../lib/db";
import { AppError } from "../../lib/errors";
import { emitEvent } from "../../lib/events/events";
import { SNOOZED } from "./conversations";
import { importantReasons, importantScore, importantSignals, type ImportantFacts, type SignalKind } from "./important-rules";
import { senderLabel } from "./message";
import { senderWeights } from "./sender-weight";

/**
 * Suggestions « Important » (V7 M5, étape 11B). Calculées à la lecture, jamais appliquées : seule une étoile posée ou
 * validée par Alex fait entrer un fil dans Important et son compteur. Un refus, ou une étoile retirée, écarte ces motifs
 * pour ce fil.
 */
export type ImportantSuggestion = {
  mailId: string;
  subject: string;
  from: string;
  receivedAt: Date;
  dueOn: string | null;
  /** Ce que la personne est pour Alex, si c'est un motif. */
  relation: string | null;
  reasons: SignalKind[];
};

type Row = {
  id: string;
  connector_id: string;
  thread_key: string;
  subject: string;
  from_address: string | null;
  from_name: string | null;
  received_at: Date;
  context_id: string | null;
  urgency: number | null;
  type: string | null;
  needs_reply: boolean;
  due_on: string | null;
  answered: boolean;
  dismissed: string[];
};

/** Le dernier mail reçu de chaque fil choisi (ou tous ses mails reçus), avec ce que les règles lisent. */
async function incoming(
  db: Queryable,
  each: "latest" | "all",
  where: string,
  params: unknown[],
): Promise<(Row & { facts: ImportantFacts })[]> {
  const rows = (
    await db.query<Row>(
      `SELECT x.*, EXISTS (SELECT 1 FROM mail_messages o WHERE o.connector_id = x.connector_id AND coalesce(o.thread_id, o.provider_id) = x.thread_key
                             AND o.folder = 'sent' AND o.received_at > x.received_at) AS answered,
              coalesce((SELECT d.signals FROM mail_important_dismissals d WHERE d.connector_id = x.connector_id AND d.thread_key = x.thread_key), '{}') AS dismissed
         FROM (SELECT ${each === "latest" ? "DISTINCT ON (m.connector_id, coalesce(m.thread_id, m.provider_id))" : ""}
                      m.item_id AS id, m.connector_id, coalesce(m.thread_id, m.provider_id) AS thread_key, m.subject, m.from_address, m.from_name,
                      m.received_at, i.context_id, t.urgency, t.type, coalesce(t.needs_reply, false) AS needs_reply, t.due_on::text AS due_on
                 FROM mail_messages m JOIN items i ON i.id = m.item_id AND i.archived_at IS NULL LEFT JOIN mail_triage t ON t.item_id = m.item_id
                WHERE m.removed_remotely_at IS NULL AND ${where}
                ORDER BY m.connector_id, coalesce(m.thread_id, m.provider_id), m.received_at DESC, m.item_id DESC) x`,
      params,
    )
  ).rows;
  const weights = await senderWeights(
    db,
    rows.map((r) => ({ id: r.id, address: r.from_address, contextId: r.context_id })),
  );
  return rows.map((r) => ({
    ...r,
    facts: {
      urgency: r.urgency,
      type: r.type,
      needsReply: r.needs_reply,
      answered: r.answered,
      dueOn: r.due_on,
      person: weights.get(r.id) ?? null,
    },
  }));
}

export async function importantSuggestions(
  db: Queryable,
  today: string,
  options: { connectorId?: string; mailId?: string; limit?: number } = {},
): Promise<ImportantSuggestion[]> {
  const rows = await incoming(
    db,
    "latest",
    `m.folder = 'inbox' AND m.handled_at IS NULL AND NOT m.is_bulk AND m.received_at > now() - interval '30 days' AND NOT ${SNOOZED}
       AND coalesce(t.type, '') <> 'newsletter' AND ($1::text IS NULL OR m.connector_id = $1)
       AND NOT EXISTS (SELECT 1 FROM mail_messages s WHERE s.connector_id = m.connector_id AND s.is_starred
                          AND coalesce(s.thread_id, s.provider_id) = coalesce(m.thread_id, m.provider_id))
       AND ($2::uuid IS NULL OR (m.connector_id, coalesce(m.thread_id, m.provider_id)) =
              (SELECT a.connector_id, coalesce(a.thread_id, a.provider_id) FROM mail_messages a WHERE a.item_id = $2))`,
    [options.connectorId ?? null, options.mailId ?? null],
  );
  return rows
    .map((r) => ({ r, reasons: importantReasons(r.facts, new Set(r.dismissed), today) }))
    .filter((s) => s.reasons.length > 0)
    .sort((a, b) => importantScore(b.reasons) - importantScore(a.reasons) || b.r.received_at.getTime() - a.r.received_at.getTime())
    .slice(0, options.limit ?? 20)
    .map(({ r, reasons }) => ({
      mailId: r.id,
      subject: r.subject.trim() || "(sans objet)",
      from: senderLabel(r.from_address ? { name: r.from_name, address: r.from_address } : null),
      receivedAt: r.received_at,
      dueOn: r.due_on,
      relation: reasons.some((s) => s.kind === "person") ? r.facts.person!.label : null,
      reasons: reasons.map((s) => s.kind),
    }));
}

/** Les signaux de tous les mails reçus d'un fil : un refus vaut pour le fil, pas pour son seul dernier mail. */
async function signalsOf(db: Queryable, mailIds: string[]) {
  const rows = await incoming(
    db,
    "all",
    `m.folder NOT IN ('sent', 'drafts') AND (m.connector_id, coalesce(m.thread_id, m.provider_id)) IN
       (SELECT a.connector_id, coalesce(a.thread_id, a.provider_id) FROM mail_messages a WHERE a.item_id = ANY($1))`,
    [mailIds],
  );
  const threads = new Map<string, { connectorId: string; threadKey: string; signals: Set<string> }>();
  for (const r of rows) {
    const id = JSON.stringify([r.connector_id, r.thread_key]);
    const thread = threads.get(id) ?? { connectorId: r.connector_id, threadKey: r.thread_key, signals: new Set<string>() };
    for (const s of importantSignals(r.facts)) thread.signals.add(s.key);
    threads.set(id, thread);
  }
  return [...threads.values()].map((t) => ({ ...t, signals: [...t.signals].slice(0, 100) }));
}

/** Écarte les motifs actuels des fils de ces mails (« Ignorer », ou une étoile retirée ici ou chez le fournisseur). */
export async function dismissImportant(client: Queryable, mailIds: string[]): Promise<number> {
  let threads = 0;
  for (const t of await signalsOf(client, mailIds)) {
    if (!t.signals.length) continue;
    threads++;
    await client.query(
      `INSERT INTO mail_important_dismissals (connector_id, thread_key, signals) VALUES ($1, $2, $3)
       ON CONFLICT (connector_id, thread_key) DO UPDATE SET updated_at = now(),
         signals = (SELECT (array_agg(DISTINCT s ORDER BY s DESC))[1:200] FROM unnest(mail_important_dismissals.signals || EXCLUDED.signals) s)`,
      [t.connectorId, t.threadKey, t.signals],
    );
  }
  return threads;
}

export const importantIgnoreInput = z.strictObject({ mailId: z.uuid(), ignored: z.boolean() });

/** « Ignorer » une suggestion, ou revenir dessus. Rien ne change chez le fournisseur. */
export async function ignoreImportant(db: Queryable, input: z.input<typeof importantIgnoreInput>, actor: Actor) {
  const data = importantIgnoreInput.parse(input);
  return withTransaction(db, async (client) => {
    if (!(await client.query(`SELECT 1 FROM mail_messages WHERE item_id = $1`, [data.mailId])).rowCount)
      throw new AppError("NOT_FOUND", "Mail introuvable.");
    if (data.ignored) await dismissImportant(client, [data.mailId]);
    else
      for (const t of await signalsOf(client, [data.mailId])) {
        // Seulement les motifs de ce fil aujourd'hui ; un refus plus ancien, sur un autre motif, reste.
        await client.query(
          `WITH kept AS (SELECT array(SELECT s FROM mail_important_dismissals d, unnest(d.signals) s
                                       WHERE d.connector_id = $1 AND d.thread_key = $2 AND NOT s = ANY($3)) AS left_over),
                gone AS (DELETE FROM mail_important_dismissals WHERE connector_id = $1 AND thread_key = $2 AND signals <@ $3::text[])
           UPDATE mail_important_dismissals SET signals = kept.left_over, updated_at = now() FROM kept
            WHERE connector_id = $1 AND thread_key = $2 AND cardinality(kept.left_over) > 0`,
          [t.connectorId, t.threadKey, t.signals],
        );
      }
    await emitEvent(client, { type: "mail.important_suggestion_decided", actor, payload: { ignored: data.ignored } });
    return { ignored: data.ignored };
  });
}
