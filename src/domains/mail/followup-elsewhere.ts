import { z } from "zod";
import { withTransaction, type Queryable } from "../../lib/db";
import { AppError } from "../../lib/errors";
import type { Actor } from "../../lib/audit/audit";
import { decryptField, type Keyring } from "../../lib/crypto/field-encryption";
import { emitEvent } from "../../lib/events/events";
import { addDays, localDate, startOfLocalDay } from "../../lib/time";
import { maskCodes } from "./conversations";
import { excerptAround, matchReason } from "./followup-rules";
import { stripQuotedReply } from "./html";
import { FOLLOWUP_ALREADY_CLOSED, getFollowup, lockFollowup, markRepliedElsewhere, type Followup } from "./followups";

/**
 * « Réponse possible sur [plateforme] » (Communication V7, 12.1, choix 50) : un message reçu ailleurs répond-il à un
 * mail resté sans réponse ? Conditions, toutes nécessaires : la conversation est directe et reliée à la MÊME fiche
 * que l'adresse du mail, le message est entrant et postérieur à l'envoi, et il reprend le sujet de la demande. Les
 * fils privés ou exclus ne sont jamais lus. SYLAS propose ; rien n'est clos ni déplacé sans le clic d'Alex.
 */
export type PossibleReply = {
  followupId: string;
  mailId: string;
  subject: string;
  entryId: string;
  threadId: string;
  platform: string;
  personId: string;
  person: string;
  address: string;
  at: Date;
  excerpt: string;
  /** Les mots communs, montrés comme motif. */
  words: string[];
  /** La source n'a donné qu'une partie du message. */
  partial: boolean;
};

/** La fiche d'une adresse, seulement quand une seule fiche vivante la porte. */
const PERSON_OF = `SELECT min(e.person_item_id::text)::uuid AS person_id
    FROM crm_emails e JOIN crm_people p ON p.item_id = e.person_item_id AND p.merged_into IS NULL
    JOIN items pi ON pi.id = p.item_id AND pi.archived_at IS NULL
   WHERE e.email = r.address HAVING count(DISTINCT e.person_item_id) = 1`;

type Candidate = {
  followup_id: string;
  mail_item_id: string;
  subject: string;
  asked: string;
  address: string;
  person_id: string;
  person: string;
  thread_id: string;
  platform: string;
  entry_id: string;
  content_encrypted: string;
  sent_at: Date;
  truncated: boolean;
};

async function candidates(db: Queryable, filter: { followupId?: string; entryId?: string }, now: Date): Promise<Candidate[]> {
  return (
    await db.query<Candidate>(
      `SELECT f.id AS followup_id, f.mail_item_id, m.subject, r.address, who.person_id, wi.title AS person,
              th.id AS thread_id, a.platform, e.id AS entry_id, e.content_encrypted, e.sent_at, e.truncated,
              coalesce((SELECT d.body FROM mail_drafts d WHERE d.mail_item_id = f.mail_item_id AND d.status = 'sent' ORDER BY d.sent_at DESC LIMIT 1),
                       CASE WHEN m.folder = 'sent' THEN m.body_text END, '') AS asked
         FROM mail_followups f
         JOIN tasks t ON t.item_id = f.task_item_id AND t.status NOT IN ('done', 'cancelled')
         JOIN items ti ON ti.id = f.task_item_id AND ti.archived_at IS NULL
         JOIN mail_messages m ON m.item_id = f.mail_item_id
         JOIN mail_followup_recipients r ON r.followup_id = f.id AND r.state <> 'replied'
         JOIN LATERAL (${PERSON_OF}) who ON who.person_id IS NOT NULL
         JOIN items wi ON wi.id = who.person_id
         JOIN message_threads th ON th.person_id = who.person_id AND th.kind = 'direct' AND th.excluded_at IS NULL AND NOT th.private_mode
         JOIN message_accounts a ON a.id = th.account_id
         JOIN LATERAL (SELECT x.id, x.content_encrypted, x.sent_at, x.truncated FROM message_entries x
                        WHERE x.thread_id = th.id AND x.direction = 'in' AND x.kind = 'text' AND x.deleted_at IS NULL
                          AND x.sent_at > f.sent_at AND x.sent_at <= $3 AND ($2::uuid IS NULL OR x.id = $2)
                        ORDER BY x.sort_key DESC LIMIT 40) e ON true
        WHERE f.status <> 'closed' AND ($1::uuid IS NULL OR f.id = $1)
          AND NOT EXISTS (SELECT 1 FROM mail_followup_decisions q WHERE q.followup_id = f.id AND q.entry_id = e.id
                             AND (q.decision <> 'later' OR q.until > $3))
        ORDER BY e.sent_at DESC`,
      [filter.followupId ?? null, filter.entryId ?? null, now],
    )
  ).rows;
}

/** Une seule proposition par suivi : le message le plus récent qui reprend le sujet. */
export async function possibleReplies(db: Queryable, keys: Keyring, now = new Date()): Promise<PossibleReply[]> {
  const found = new Map<string, PossibleReply>();
  for (const c of await candidates(db, {}, now)) {
    if (found.has(c.followup_id)) continue;
    const text = (JSON.parse(decryptField(keys, c.content_encrypted, `message_entries/${c.entry_id}`)) as { text: string }).text;
    const reason = matchReason({ subject: c.subject, body: stripQuotedReply(c.asked) }, text, [c.person]);
    if (!reason) continue;
    const words = [...reason.subject, ...reason.body].slice(0, 4);
    found.set(c.followup_id, {
      followupId: c.followup_id,
      mailId: c.mail_item_id,
      subject: c.subject,
      entryId: c.entry_id,
      threadId: c.thread_id,
      platform: c.platform,
      personId: c.person_id,
      person: c.person,
      address: c.address,
      at: c.sent_at,
      excerpt: maskCodes(excerptAround(text, words)),
      words,
      partial: c.truncated,
    });
  }
  return [...found.values()];
}

export const followupDecisionInput = z.strictObject({
  id: z.uuid(),
  entryId: z.uuid(),
  decision: z.enum(["closed", "partial", "unrelated", "later"]),
  remaining: z.string().trim().max(500).nullish(),
});

/**
 * Décider d'une réponse possible. L'état est relu sous verrou : si la réponse est arrivée par mail entre-temps, rien
 * n'est écrit. « Clôturer » ne vaut que pour cette personne ; les autres destinataires restent attendus.
 */
export async function decidePossibleReply(
  db: Queryable,
  input: z.input<typeof followupDecisionInput>,
  actor: Actor,
  now = new Date(),
): Promise<{ followup: Followup; remaining: number | null }> {
  const data = followupDecisionInput.parse(input);
  const today = localDate(now);
  return withTransaction(db, async (client) => {
    const row = await lockFollowup(client, data.id);
    if (!row.still) throw new AppError("CONFLICT", FOLLOWUP_ALREADY_CLOSED);
    // Le message doit toujours être un candidat : fil encore relié et visible, personne encore attendue, pas déjà tranché.
    const matches = await candidates(client, { followupId: data.id, entryId: data.entryId }, now);
    if (!matches.length) throw new AppError("CONFLICT", "Ce rapprochement n'est plus d'actualité : actualise les suivis.");
    // « Plus tard » : demain, à l'ouverture de la journée.
    const until = data.decision === "later" ? startOfLocalDay(addDays(today, 1)) : null;
    await client.query(
      `INSERT INTO mail_followup_decisions (followup_id, entry_id, decision, until) VALUES ($1, $2, $3, $4)
       ON CONFLICT (followup_id, entry_id) DO UPDATE SET decision = $3, until = $4, decided_at = now()`,
      [data.id, data.entryId, data.decision, until],
    );
    let remaining: number | null = null;
    if (data.decision === "closed")
      remaining = await markRepliedElsewhere(
        client,
        row,
        matches.map((m) => m.address),
        matches[0]!.sent_at,
        actor,
        today,
      );
    if (data.decision === "partial")
      await client.query("UPDATE mail_followups SET status = 'partial', remaining = coalesce($2, remaining) WHERE id = $1", [
        data.id,
        data.remaining || null,
      ]);
    await emitEvent(client, {
      type: "mail.followup_changed",
      actor,
      itemId: row.mail_item_id,
      payload: { change: `elsewhere_${data.decision}` },
    });
    return { followup: (await getFollowup(client, data.id, today))!, remaining };
  });
}
