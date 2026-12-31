import { decryptField, encryptField, type Keyring } from "../../lib/crypto/field-encryption";
import type { Queryable } from "../../lib/db";
import { addDays, localDate, startOfLocalDay } from "../../lib/time";
import { buildDetail, type HeartSample, type WorkoutDetail } from "./splits";
import type { TrackPoint } from "./tracks";

/**
 * Garde et relit le détail d'une séance (allure au kilomètre, cardio) : chiffré, avec un contexte propre à
 * la séance. Écrit à l'import, dans la transaction de l'import, qui émet déjà son événement.
 */
export const DETAIL_CONTEXT = (workoutId: string) => `workout_details.detail:${workoutId}`;

export type DetailSource = "strava_archive" | "apple_health" | "file";

/**
 * Calcule et garde le détail d'une séance. Un détail déjà là n'est remplacé que s'il gagne quelque chose :
 * le cardio qu'il n'avait pas, ou des kilomètres qu'il n'avait pas. Rend vrai si quelque chose a été écrit.
 */
export async function saveDetail(
  db: Queryable,
  keyring: Keyring,
  workoutId: string,
  points: readonly TrackPoint[],
  samples: readonly HeartSample[],
  source: DetailSource,
): Promise<boolean> {
  const detail = buildDetail(points, samples);
  if (!detail) return false;
  const existing = (
    await db.query<{ split_count: number; has_hr: boolean }>(`SELECT split_count, has_hr FROM workout_details WHERE workout_item_id = $1`, [
      workoutId,
    ])
  ).rows[0];
  const hasHr = detail.hr !== null;
  if (existing && !((hasHr && !existing.has_hr) || (detail.splits.length > 0 && existing.split_count === 0))) return false;
  // Remplacer ne doit rien perdre : on garde le cardio ou les kilomètres de l'ancien si le nouveau ne les a pas.
  let merged = detail;
  if (existing) {
    const old = await readDetail(db, keyring, workoutId);
    if (old) merged = { version: 1, splits: detail.splits.length ? detail.splits : old.splits, hr: detail.hr ?? old.hr };
  }
  await db.query(
    `INSERT INTO workout_details (workout_item_id, detail_enc, split_count, has_hr, source) VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (workout_item_id) DO UPDATE SET detail_enc = EXCLUDED.detail_enc, split_count = EXCLUDED.split_count,
       has_hr = EXCLUDED.has_hr, source = EXCLUDED.source`,
    [workoutId, encryptField(keyring, JSON.stringify(merged), DETAIL_CONTEXT(workoutId)), merged.splits.length, merged.hr !== null, source],
  );
  return true;
}

/** Le détail d'une séance ; null s'il n'y en a pas, ou s'il est illisible (clé changée). */
export async function readDetail(db: Queryable, keyring: Keyring, workoutId: string): Promise<WorkoutDetail | null> {
  const row = (await db.query<{ detail_enc: string }>(`SELECT detail_enc FROM workout_details WHERE workout_item_id = $1`, [workoutId]))
    .rows[0];
  if (!row) return null;
  try {
    const detail = JSON.parse(decryptField(keyring, row.detail_enc, DETAIL_CONTEXT(workoutId))) as WorkoutDetail;
    return detail.version === 1 && Array.isArray(detail.splits) ? detail : null;
  } catch {
    return null;
  }
}

/** Mois sur lesquels la fréquence maximale observée est cherchée. */
export const MAX_HR_WINDOW_DAYS = 365;

/**
 * La fréquence cardiaque maximale observée d'Alex : la plus haute mesurée sur une séance des douze derniers
 * mois. C'est la référence des zones ; null tant qu'aucune séance n'a de cardio. Ce n'est pas une mesure
 * médicale : l'écran dit d'où elle vient.
 */
export async function observedMaxHr(db: Queryable, today = localDate()): Promise<number | null> {
  const row = (
    await db.query<{ max: number | null }>(
      `SELECT max(w.max_hr)::int AS max FROM workouts w JOIN items i ON i.id = w.item_id
        WHERE w.status = 'done' AND i.archived_at IS NULL AND w.max_hr BETWEEN 120 AND 230 AND w.started_at >= $1`,
      [startOfLocalDay(addDays(today, -MAX_HR_WINDOW_DAYS))],
    )
  ).rows[0];
  return row?.max ?? null;
}
