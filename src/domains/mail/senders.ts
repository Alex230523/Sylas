import { z } from "zod";
import { AppError } from "../../lib/errors";
import { withTransaction, type Queryable } from "../../lib/db";
import { audit, type Actor } from "../../lib/audit/audit";
import { emitEvent } from "../../lib/events/events";

/**
 * Expéditeurs reliés à une casquette (demande d'Alex du 17/12/2026) : une
 * adresse, ou tout un domaine (« @club.example »). Les mails de cet expéditeur
 * portent la casquette — ceux qui arrivent (avant la proposition de l'IA) et
 * ceux qui sont déjà là. Une adresse précise passe devant son domaine.
 */
const contextId = z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/);

export const senderSchema = z
  .string()
  .trim()
  .toLowerCase()
  .max(320)
  .refine(
    (s) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(s) || /^@[^@\s]+\.[^@\s]+$/.test(s),
    "une adresse (nom@exemple.be) ou un domaine (@exemple.be)",
  );

export const senderContextSchema = z.object({ sender: senderSchema, contextId });

export type SenderContext = { sender: string; contextId: string; contextLabel: string; contextColor: string; mails: number };

/** Le domaine d'une adresse, avec son « @ ». */
export function domainOf(address: string): string {
  return address.slice(address.lastIndexOf("@")).toLowerCase();
}

export async function listSenderContexts(db: Queryable): Promise<SenderContext[]> {
  const rows = await db.query<{ sender: string; context_id: string; label: string; color: string; mails: number }>(
    `SELECT s.sender, s.context_id, c.label, c.color,
            (SELECT count(*)::int FROM mail_messages m
              WHERE lower(m.from_address) = s.sender OR (s.sender LIKE '@%' AND lower(m.from_address) LIKE '%' || s.sender)) AS mails
       FROM mail_sender_contexts s JOIN contexts c ON c.id = s.context_id
      ORDER BY c.position, s.sender`,
  );
  return rows.rows.map((r) => ({
    sender: r.sender,
    contextId: r.context_id,
    contextLabel: r.label,
    contextColor: r.color,
    mails: r.mails,
  }));
}

/** La casquette reliée à un expéditeur : l'adresse précise d'abord, puis son domaine. */
export async function senderContextFor(db: Queryable, address: string | null): Promise<string | null> {
  if (!address) return null;
  const lower = address.trim().toLowerCase();
  const row = (
    await db.query<{ context_id: string }>(
      `SELECT context_id FROM mail_sender_contexts WHERE sender = $1 OR sender = $2 ORDER BY (sender = $1) DESC LIMIT 1`,
      [lower, domainOf(lower)],
    )
  ).rows[0];
  return row?.context_id ?? null;
}

/** Relier (ou changer) : les mails déjà là de cet expéditeur prennent la casquette. */
export async function setSenderContext(
  db: Queryable,
  input: z.input<typeof senderContextSchema>,
  actor: Actor,
): Promise<{ sender: string; updated: number }> {
  const data = senderContextSchema.parse(input);
  return withTransaction(db, async (client) => {
    const context = await client.query(`SELECT 1 FROM contexts WHERE id = $1 AND archived_at IS NULL`, [data.contextId]);
    if (!context.rowCount) throw new AppError("INVALID_INPUT", "cette casquette n'existe pas ou est archivée");
    await client.query(
      `INSERT INTO mail_sender_contexts (sender, context_id) VALUES ($1, $2)
       ON CONFLICT (sender) DO UPDATE SET context_id = EXCLUDED.context_id`,
      [data.sender, data.contextId],
    );
    // Un domaine ne repasse pas sur les adresses de ce domaine reliées une à une.
    const updated = await client.query(
      `UPDATE items i SET context_id = $2
         FROM mail_messages m
        WHERE m.item_id = i.id AND i.context_id IS DISTINCT FROM $2
          AND (lower(m.from_address) = $1
               OR ($1 LIKE '@%' AND lower(m.from_address) LIKE '%' || $1
                   AND NOT EXISTS (SELECT 1 FROM mail_sender_contexts s WHERE s.sender = lower(m.from_address))))`,
      [data.sender, data.contextId],
    );
    const scope = data.sender.startsWith("@") ? "domain" : "address";
    await emitEvent(client, {
      type: "mail.sender_context_changed",
      actor,
      payload: { change: "linked", scope, mails: updated.rowCount ?? 0 },
    });
    await audit(client, { actor, action: "mail.sender_context_linked", target: data.contextId, details: { scope } });
    return { sender: data.sender, updated: updated.rowCount ?? 0 };
  });
}

/** Délier : les mails gardent leur casquette (rien ne bouge en arrière). */
export async function removeSenderContext(db: Queryable, sender: string, actor: Actor): Promise<void> {
  const key = senderSchema.parse(sender);
  await withTransaction(db, async (client) => {
    const removed = await client.query(`DELETE FROM mail_sender_contexts WHERE sender = $1`, [key]);
    if (!removed.rowCount) throw new AppError("NOT_FOUND", "cet expéditeur n'est relié à aucune casquette");
    const scope = key.startsWith("@") ? "domain" : "address";
    await emitEvent(client, { type: "mail.sender_context_changed", actor, payload: { change: "unlinked", scope, mails: 0 } });
    await audit(client, { actor, action: "mail.sender_context_unlinked", details: { scope } });
  });
}
