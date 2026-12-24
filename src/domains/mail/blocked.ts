import { z } from "zod";
import { audit, type Actor } from "../../lib/audit/audit";
import { withTransaction, type Queryable } from "../../lib/db";
import { AppError } from "../../lib/errors";
import { emitEvent } from "../../lib/events/events";
import { manageMails } from "./manage";
import { domainOf, senderSchema, sentBy } from "./senders";
import { isSharedDomain } from "./shared-domains";

/**
 * Bloquer un expéditeur (V7 M6, étape 11A) : ses prochains mails vont dans les Indésirables dès leur arrivée, dans
 * SYLAS puis chez le fournisseur. Le blocage vit dans SYLAS : ni Gmail ni Outlook ne reçoivent de règle, et rien n'est
 * supprimé. L'expéditeur n'en sait rien.
 */
export const blockInput = z.strictObject({
  mailId: z.uuid(),
  scope: z.enum(["address", "domain"]),
  /** Ranger aussi ses mails encore en boîte de réception (annulable 20 secondes). */
  moveExisting: z.boolean().default(false),
});

const scopeOf = (sender: string) => (sender.startsWith("@") ? ("domain" as const) : ("address" as const));

/**
 * Un mail qui arrive vient-il d'un expéditeur bloqué ? Un jour de marge avant le blocage (un mail encore en route) ;
 * les mails plus anciens d'une première synchronisation gardent leur place.
 */
export async function isBlockedSender(db: Queryable, address: string | null, receivedAt: Date): Promise<boolean> {
  if (!address) return false;
  const lower = address.trim().toLowerCase();
  const hit = await db.query(
    `SELECT 1 FROM mail_blocked_senders WHERE sender IN ($1, $2) AND $3::timestamptz >= created_at - interval '1 day'`,
    [lower, domainOf(lower), receivedAt],
  );
  return Boolean(hit.rowCount);
}

/** Les adresses des boîtes d'Alex : ni elles ni leur domaine ne se bloquent. */
export async function ownAddresses(db: Queryable): Promise<string[]> {
  const rows = await db.query<{ a: string }>(
    `SELECT lower(config->>'address') AS a FROM connectors WHERE kind IN ('gmail', 'outlook') AND config->>'address' IS NOT NULL`,
  );
  return rows.rows.map((r) => r.a);
}

export async function blockSender(db: Queryable, input: z.input<typeof blockInput>, actor: Actor) {
  const data = blockInput.parse(input);
  return withTransaction(db, async (client) => {
    const row = (
      await client.query<{ a: string | null }>(`SELECT lower(from_address) AS a FROM mail_messages WHERE item_id = $1`, [data.mailId])
    ).rows[0];
    if (!row?.a) throw new AppError("NOT_FOUND", "Ce mail n'a pas d'expéditeur.");
    const sender = senderSchema.parse(data.scope === "domain" ? domainOf(row.a) : row.a);
    const own = await ownAddresses(client);
    if (own.includes(row.a) || (data.scope === "domain" && own.some((a) => domainOf(a) === sender)))
      throw new AppError("INVALID_INPUT", "C'est une de tes adresses : elle ne se bloque pas.");
    if (data.scope === "domain" && isSharedDomain(sender))
      throw new AppError("INVALID_INPUT", `${sender.slice(1)} est partagé par beaucoup de monde : bloque seulement l'adresse.`);
    await client.query(`INSERT INTO mail_blocked_senders (sender) VALUES ($1) ON CONFLICT DO NOTHING`, [sender]);
    const ids = data.moveExisting
      ? (
          await client.query<{ id: string }>(
            `SELECT m.item_id AS id FROM mail_messages m WHERE m.folder = 'inbox' AND ${sentBy("$1")} ORDER BY m.received_at DESC LIMIT 2000`,
            [sender],
          )
        ).rows.map((r) => r.id)
      : [];
    const moved = ids.length ? (await manageMails(client, { mailIds: ids, action: "spam" }, actor)).changed : 0;
    await emitEvent(client, { type: "mail.sender_block_changed", actor, payload: { blocked: true, scope: data.scope, mails: moved } });
    await audit(client, { actor, action: "mail.sender_blocked", details: { scope: data.scope, mails: moved } });
    return { sender, moved };
  });
}

/** Débloquer : les prochains mails arrivent normalement ; ceux déjà rangés restent dans les Indésirables. */
export async function unblockSender(db: Queryable, input: { sender: string }, actor: Actor) {
  const sender = senderSchema.parse(input.sender);
  await withTransaction(db, async (client) => {
    const removed = await client.query(`DELETE FROM mail_blocked_senders WHERE sender = $1`, [sender]);
    if (!removed.rowCount) throw new AppError("NOT_FOUND", "Cet expéditeur n'est pas bloqué.");
    await emitEvent(client, { type: "mail.sender_block_changed", actor, payload: { blocked: false, scope: scopeOf(sender), mails: 0 } });
    await audit(client, { actor, action: "mail.sender_unblocked", details: { scope: scopeOf(sender) } });
  });
  return { sender };
}

export async function listBlockedSenders(db: Queryable): Promise<{ sender: string; since: Date; mails: number }[]> {
  return (
    await db.query<{ sender: string; since: Date; mails: number }>(
      `SELECT b.sender, b.created_at AS since,
              (SELECT count(*)::int FROM mail_messages m WHERE m.received_at >= b.created_at AND ${sentBy("b.sender")}) AS mails
         FROM mail_blocked_senders b ORDER BY b.created_at DESC`,
    )
  ).rows;
}
