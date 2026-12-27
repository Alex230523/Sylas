import { z } from "zod";
import { audit, type Actor } from "../../lib/audit/audit";
import { withTransaction, type Queryable } from "../../lib/db";
import { AppError } from "../../lib/errors";
import { emitEvent } from "../../lib/events/events";
import { TIME_ZONE } from "../../lib/time";

/**
 * Les vieux mails (demande d'Alex du 27/12/2026 : « des spams de 650 jours dans Aujourd'hui, du bruit pour rien »).
 *
 * - LA LIMITE D'ÂGE : au-delà de tant de jours (250 par défaut, réglable), un mail de la boîte de réception n'entre
 *   plus dans « À traiter » d'Aujourd'hui ni dans la préparation d'un rendez-vous (`attention.ts`), et l'IA ne le
 *   trie plus (`triage.ts`). Il reste dans Mails, où rien ne change. L'âge se compte en jours de Bruxelles.
 * - LE MÉNAGE : marquer traités d'un coup les mails plus vieux que la limite, dans SYLAS seulement (rien ne bouge
 *   chez Gmail ni Outlook). Le dernier ménage s'annule : les mails qu'il a marqués reviennent à traiter, eux seuls.
 *
 * Les événements portent un nombre et une limite, jamais un objet ni un expéditeur.
 */
export const DEFAULT_MAIL_MAX_AGE_DAYS = 250;
export const mailAgeInput = z.strictObject({ days: z.number().int().min(30).max(3650) });

export async function mailMaxAgeDays(db: Queryable): Promise<number> {
  const row = (await db.query<{ max_age_days: number }>(`SELECT max_age_days FROM mail_age_settings`)).rows[0];
  return row?.max_age_days ?? DEFAULT_MAIL_MAX_AGE_DAYS;
}

export async function setMailMaxAge(db: Queryable, input: z.input<typeof mailAgeInput>, actor: Actor): Promise<void> {
  const { days } = mailAgeInput.parse(input);
  await withTransaction(db, async (client) => {
    await client.query(
      `INSERT INTO mail_age_settings (id, max_age_days) VALUES (true, $1) ON CONFLICT (id) DO UPDATE SET max_age_days = $1`,
      [days],
    );
    await emitEvent(client, { type: "mail.old_mails_changed", actor, payload: { change: "limit", days, mails: 0 } });
  });
}

/** Le premier instant « pas trop vieux » : le début du jour de Bruxelles situé `days` jours avant `today`. */
export const OLD_MAIL_CUTOFF = `(($1::date - $2::int)::timestamp AT TIME ZONE '${TIME_ZONE}')`;

/** Ce que le ménage viserait : les mails reçus, jamais traités, plus vieux que la limite. Un mail mis de côté par Alex n'est pas touché. */
const OLD_UNHANDLED = `m.folder = 'inbox' AND m.handled_at IS NULL AND m.removed_remotely_at IS NULL AND i.archived_at IS NULL
   AND m.received_at < ${OLD_MAIL_CUTOFF}`;

export type OldMails = {
  days: number;
  /** Mails de la boîte de réception, jamais traités, plus vieux que la limite. */
  count: number;
  /** Le plus ancien d'entre eux. */
  oldest: Date | null;
  /** Le dernier ménage, s'il peut encore s'annuler. */
  lastCleanup: { id: string; at: Date; mails: number; days: number } | null;
};

export async function oldMails(db: Queryable, today: string): Promise<OldMails> {
  const days = await mailMaxAgeDays(db);
  const row = (
    await db.query<{ n: number; oldest: Date | null }>(
      `SELECT count(*)::int AS n, min(m.received_at) AS oldest FROM mail_messages m JOIN items i ON i.id = m.item_id WHERE ${OLD_UNHANDLED}`,
      [today, days],
    )
  ).rows[0]!;
  const last = (
    await db.query<{ id: string; created_at: Date; mails: number; max_age_days: number }>(
      `SELECT id::text, created_at, mails, max_age_days FROM mail_old_cleanups WHERE undone_at IS NULL ORDER BY created_at DESC LIMIT 1`,
    )
  ).rows[0];
  return {
    days,
    count: row.n,
    oldest: row.oldest,
    lastCleanup: last ? { id: last.id, at: last.created_at, mails: last.mails, days: last.max_age_days } : null,
  };
}

/**
 * Le ménage : tous les mails plus vieux que la limite passent « traités » dans SYLAS. Rien ne part chez le
 * fournisseur ; un mail déjà traité, retiré ou archivé n'est pas touché. Rend le nombre de mails marqués.
 */
export async function cleanOldMails(db: Queryable, today: string, actor: Actor): Promise<{ mails: number; days: number }> {
  return withTransaction(db, async (client) => {
    const days = await mailMaxAgeDays(client);
    // L'instant de la transaction : le même pour tous les mails, c'est lui qui permet d'annuler ce ménage-là.
    const stamp = (await client.query<{ now: Date }>(`SELECT now()`)).rows[0]!.now;
    const mails =
      (
        await client.query(`UPDATE mail_messages m SET handled_at = $3 FROM items i WHERE i.id = m.item_id AND ${OLD_UNHANDLED}`, [
          today,
          days,
          stamp,
        ])
      ).rowCount ?? 0;
    if (!mails) throw new AppError("INVALID_INPUT", `Aucun mail à traiter n'a plus de ${days} jours.`);
    await client.query(`INSERT INTO mail_old_cleanups (handled_at, max_age_days, mails) VALUES ($1, $2, $3)`, [stamp, days, mails]);
    await emitEvent(client, { type: "mail.old_mails_changed", actor, payload: { change: "cleaned", days, mails } });
    await audit(client, { actor, action: "mail.old_mails_cleaned", details: { days, mails } });
    return { mails, days };
  });
}

/** Annule le dernier ménage : les mails qu'il a marqués, et eux seuls, reviennent à traiter. */
export async function undoOldMailsCleanup(db: Queryable, actor: Actor): Promise<{ mails: number }> {
  return withTransaction(db, async (client) => {
    const last = (
      await client.query<{ id: string; handled_at: Date; max_age_days: number }>(
        `SELECT id, handled_at, max_age_days FROM mail_old_cleanups WHERE undone_at IS NULL ORDER BY created_at DESC LIMIT 1 FOR UPDATE`,
      )
    ).rows[0];
    if (!last) throw new AppError("NOT_FOUND", "Aucun ménage à annuler.");
    const mails = (await client.query(`UPDATE mail_messages SET handled_at = NULL WHERE handled_at = $1`, [last.handled_at])).rowCount ?? 0;
    await client.query(`UPDATE mail_old_cleanups SET undone_at = now() WHERE id = $1`, [last.id]);
    await emitEvent(client, { type: "mail.old_mails_changed", actor, payload: { change: "restored", days: last.max_age_days, mails } });
    await audit(client, { actor, action: "mail.old_mails_restored", details: { mails } });
    return { mails };
  });
}
