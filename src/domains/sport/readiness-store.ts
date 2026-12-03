import type { Queryable } from "../../lib/db";
import type { Keyring } from "../../lib/crypto/field-encryption";
import { addDays } from "../../lib/time";
import { readMetric, readSleepHours } from "../health/metrics";
import { computeReadiness, READINESS_RULES, type Readiness, type ReadinessLevel, type ReadinessReason } from "./readiness";

/**
 * Forme du jour : calculée par le worker (qui seul lit les mesures en clair
 * hors de la zone santé), gardée sous forme d'un niveau et de raisons
 * génériques dans `sport_readiness`. Les écrans lisent cette ligne, jamais
 * les mesures.
 */
export async function computeAndStoreReadiness(db: Queryable, keyring: Keyring, today: string): Promise<Readiness> {
  const from = addDays(today, -READINESS_RULES.baselineDays);
  const [sleep, hrv, restingHr] = await Promise.all([
    readSleepHours(db, keyring, from, today),
    readMetric(db, keyring, "hrv", from, today),
    readMetric(db, keyring, "resting_hr", from, today),
  ]);
  const readiness = computeReadiness({ today, sleep, hrv, restingHr });
  await db.query(
    `INSERT INTO sport_readiness (day, level, reasons, computed_at) VALUES ($1, $2, $3, now())
     ON CONFLICT (day) DO UPDATE SET level = EXCLUDED.level, reasons = EXCLUDED.reasons, computed_at = now()`,
    [today, readiness.level, readiness.reasons],
  );
  return readiness;
}

export type StoredReadiness = Readiness & { day: string; computedAt: Date; notifiedAt: Date | null };

export async function getReadiness(db: Queryable, day: string): Promise<StoredReadiness | null> {
  const row = (
    await db.query<{ level: ReadinessLevel; reasons: ReadinessReason[]; computed_at: Date; notified_at: Date | null }>(
      `SELECT level, reasons, computed_at, notified_at FROM sport_readiness WHERE day = $1`,
      [day],
    )
  ).rows[0];
  return row ? { day, level: row.level, reasons: row.reasons, computedAt: row.computed_at, notifiedAt: row.notified_at } : null;
}

/** Note que la version allégée a été proposée ce jour-là (une seule notification par jour). */
export async function markReadinessNotified(db: Queryable, day: string): Promise<boolean> {
  const result = await db.query(`UPDATE sport_readiness SET notified_at = now() WHERE day = $1 AND notified_at IS NULL`, [day]);
  return Boolean(result.rowCount);
}
