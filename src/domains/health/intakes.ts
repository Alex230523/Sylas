import { z } from "zod";
import { AppError } from "../../lib/errors";
import { withTransaction, type PoolClient, type Queryable } from "../../lib/db";
import type { Actor } from "../../lib/audit/audit";
import type { Keyring } from "../../lib/crypto/field-encryption";
import { emitEvent } from "../../lib/events/events";
import { isLocalDate, zonedTimeToInstant } from "../../lib/time";
import { formatDose, slotTimesOn, type Unit } from "./format";
import { HEALTH_CONTEXT, open } from "./secure";
import { endLowStockEpisode } from "./treatments";

/**
 * Prises du jour : les créneaux (« 8 h », « 21 h ») tirés des posologies, ce
 * qui a été pris ou sauté, et le stock qui baisse à chaque prise.
 *
 * Deux façons de lire, selon ce que l'écran a le droit de montrer :
 * - sans le trousseau (cockpit, notification, « C'est pris » sans
 *   reconfirmer) : des créneaux et des nombres, jamais un nom ;
 * - avec le trousseau (zone santé, connexion récente) : le détail.
 */
export type SlotEntry = {
  treatmentId: string;
  /** Nom et dose : seulement si l'appelant a donné le trousseau. */
  name: string | null;
  dose: string | null;
  status: "taken" | "skipped" | null;
};
export type DaySlot = { time: string; at: Date; entries: SlotEntry[]; pending: number };

type ScheduleRow = {
  item_id: string;
  name_enc: string;
  unit: Unit;
  dose: string;
  times: string[];
  weekdays: number[];
  starts_on: string;
  ends_on: string | null;
  active: boolean;
};

async function scheduledTreatments(db: Queryable): Promise<ScheduleRow[]> {
  const rows = await db.query<ScheduleRow>(
    `SELECT t.item_id, t.name_enc, t.unit, t.dose, t.times, t.weekdays, t.starts_on, t.ends_on, t.active
       FROM health_treatments t JOIN items i ON i.id = t.item_id
      WHERE i.archived_at IS NULL AND t.active AND cardinality(t.times) > 0`,
  );
  return rows.rows;
}

/** Les créneaux d'un jour (heure de Bruxelles), dans l'ordre, avec ce qui a déjà été noté. */
export async function daySchedule(db: Queryable, date: string, keyring: Keyring | null = null): Promise<DaySlot[]> {
  if (!isLocalDate(date)) throw new AppError("INVALID_INPUT", "date attendue au format AAAA-MM-JJ");
  const treatments = await scheduledTreatments(db);
  const slots = new Map<string, DaySlot>();
  for (const t of treatments) {
    for (const time of slotTimesOn(
      { active: t.active, times: t.times, weekdays: t.weekdays, startsOn: t.starts_on, endsOn: t.ends_on },
      date,
    )) {
      const slot = slots.get(time) ?? { time, at: zonedTimeToInstant(date, time), entries: [], pending: 0 };
      slot.entries.push({
        treatmentId: t.item_id,
        name: keyring ? open(keyring, t.name_enc, HEALTH_CONTEXT.treatmentName(t.item_id)) : null,
        dose: keyring ? formatDose(Number(t.dose), t.unit) : null,
        status: null,
      });
      slots.set(time, slot);
    }
  }
  const list = [...slots.values()].sort((a, b) => a.time.localeCompare(b.time));
  if (!list.length) return list;
  const recorded = await db.query<{ treatment_item_id: string; slot_at: Date; status: "taken" | "skipped" }>(
    `SELECT treatment_item_id, slot_at, status FROM health_intakes WHERE slot_at = ANY($1::timestamptz[])`,
    [list.map((s) => s.at)],
  );
  for (const slot of list) {
    for (const entry of slot.entries) {
      entry.status =
        recorded.rows.find((r) => r.treatment_item_id === entry.treatmentId && r.slot_at.getTime() === slot.at.getTime())?.status ?? null;
    }
    slot.pending = slot.entries.filter((e) => e.status === null).length;
    if (keyring) slot.entries.sort((a, b) => (a.name ?? "").localeCompare(b.name ?? "", "fr"));
  }
  return list;
}

/** Note une prise et fait suivre le stock : une prise retire la dose, l'annuler la rend. */
async function record(client: PoolClient, treatmentId: string, slotAt: Date, status: "taken" | "skipped"): Promise<boolean> {
  // Verrou sur le traitement : deux « C'est pris » simultanés (double appui)
  // passent l'un après l'autre, et le stock ne baisse qu'une fois.
  await client.query(`SELECT 1 FROM health_treatments WHERE item_id = $1 FOR UPDATE`, [treatmentId]);
  const previous = (
    await client.query<{ status: "taken" | "skipped" }>(
      `SELECT status FROM health_intakes WHERE treatment_item_id = $1 AND slot_at = $2 FOR UPDATE`,
      [treatmentId, slotAt],
    )
  ).rows[0];
  if (previous?.status === status) return false;
  await client.query(
    `INSERT INTO health_intakes (treatment_item_id, slot_at, status) VALUES ($1, $2, $3)
     ON CONFLICT (treatment_item_id, slot_at) DO UPDATE SET status = EXCLUDED.status, recorded_at = now()`,
    [treatmentId, slotAt, status],
  );
  const delta = status === "taken" ? -1 : previous?.status === "taken" ? 1 : 0;
  if (delta) {
    await client.query(`UPDATE health_treatments SET stock = greatest(stock + $2 * dose, 0) WHERE item_id = $1 AND stock IS NOT NULL`, [
      treatmentId,
      delta,
    ]);
    if (delta > 0) await endLowStockEpisode(client, treatmentId);
  }
  return true;
}

export const intakeInputSchema = z.object({
  treatmentId: z.uuid(),
  /** Créneau prévu (instant) ; absent = prise « au besoin », maintenant. */
  slotAt: z.coerce.date().nullish(),
  status: z.enum(["taken", "skipped"]),
});

export async function recordIntake(db: Queryable, input: z.input<typeof intakeInputSchema>, actor: Actor, now = new Date()): Promise<void> {
  const data = intakeInputSchema.parse(input);
  await withTransaction(db, async (client) => {
    const exists = await client.query(
      `SELECT 1 FROM health_treatments t JOIN items i ON i.id = t.item_id WHERE t.item_id = $1 AND i.archived_at IS NULL`,
      [data.treatmentId],
    );
    if (!exists.rowCount) throw new AppError("NOT_FOUND");
    if (await record(client, data.treatmentId, data.slotAt ?? now, data.status)) {
      await emitEvent(client, {
        type: "health.intake_recorded",
        actor,
        itemId: data.treatmentId,
        payload: { status: data.status, count: 1 },
      });
    }
  });
}

export const slotInputSchema = z.object({
  date: z.string().refine(isLocalDate, "date attendue au format AAAA-MM-JJ"),
  time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
});

/**
 * « C'est pris » pour tout un créneau : chaque traitement prévu à cette heure
 * et pas encore noté passe à « pris ». Ne demande pas le trousseau : rien
 * n'est lu, seulement écrit (utilisable depuis le cockpit ou la notification).
 */
export async function confirmSlot(db: Queryable, input: z.input<typeof slotInputSchema>, actor: Actor): Promise<number> {
  return markSlot(db, input, "taken", actor);
}

/**
 * « Pas ce soir » (plan unique 20) : chaque prise du créneau encore à noter passe à « sautée ».
 * Une prise déjà notée (prise ou sautée) ne bouge pas : un « pas ce soir » arrivé après un
 * « c'est pris » ne rend pas la dose au stock.
 */
export async function skipSlot(db: Queryable, input: z.input<typeof slotInputSchema>, actor: Actor): Promise<number> {
  return markSlot(db, input, "skipped", actor);
}

/** Le créneau exact (jour et heure) : seulement ce qui y est prévu, et seulement ce qui n'est pas encore noté. */
async function markSlot(db: Queryable, input: z.input<typeof slotInputSchema>, status: "taken" | "skipped", actor: Actor): Promise<number> {
  const data = slotInputSchema.parse(input);
  const slot = (await daySchedule(db, data.date)).find((s) => s.time === data.time);
  if (!slot) throw new AppError("NOT_FOUND", "aucune prise prévue à cette heure");
  return withTransaction(db, async (client) => {
    let count = 0;
    for (const entry of slot.entries) {
      if (entry.status !== null) continue;
      // Relu sous le verrou du traitement : un second appui pendant le premier trouve la prise déjà notée.
      await client.query(`SELECT 1 FROM health_treatments WHERE item_id = $1 FOR UPDATE`, [entry.treatmentId]);
      const already = await client.query(`SELECT 1 FROM health_intakes WHERE treatment_item_id = $1 AND slot_at = $2`, [
        entry.treatmentId,
        slot.at,
      ]);
      if (already.rowCount) continue;
      if (await record(client, entry.treatmentId, slot.at, status)) count++;
    }
    // Un seul événement pour le créneau, sans dire lesquels.
    if (count) await emitEvent(client, { type: "health.intake_recorded", actor, itemId: null, payload: { status, count } });
    return count;
  });
}

export type IntakeHistoryEntry = { at: Date; status: "taken" | "skipped"; treatmentId: string; name: string };

/** Les prises des derniers jours (zone santé). */
export async function listIntakeHistory(db: Queryable, keyring: Keyring, days = 14, now = new Date()): Promise<IntakeHistoryEntry[]> {
  const rows = await db.query<{ treatment_item_id: string; slot_at: Date; status: "taken" | "skipped"; name_enc: string }>(
    `SELECT h.treatment_item_id, h.slot_at, h.status, t.name_enc
       FROM health_intakes h JOIN health_treatments t ON t.item_id = h.treatment_item_id
      WHERE h.slot_at >= $1 AND h.slot_at <= $2
      ORDER BY h.slot_at DESC
      LIMIT 500`,
    [new Date(now.getTime() - days * 86_400_000), new Date(now.getTime() + 86_400_000)],
  );
  return rows.rows.map((r) => ({
    at: r.slot_at,
    status: r.status,
    treatmentId: r.treatment_item_id,
    name: open(keyring, r.name_enc, HEALTH_CONTEXT.treatmentName(r.treatment_item_id))!,
  }));
}
