import { z } from "zod";
import type { Actor } from "../../lib/audit/audit";
import { withTransaction, type Queryable } from "../../lib/db";
import { AppError } from "../../lib/errors";
import { emitEvent } from "../../lib/events/events";
import { windowStats } from "../home/sensor-history";
import type { SleepValue } from "./measures";

/**
 * Nuits et air de la chambre (ADR 0060) : pour chaque nuit dont Apple Santé a
 * donné le coucher ET le réveil, ce que les capteurs désignés par Alex ont
 * relevé entre ces deux instants. Coupé par défaut ; rien n'est stocké ; lu
 * dans la zone santé seulement, jamais dans la page Maison ni chez un proche.
 *
 * Ce module DÉCRIT (moyenne, étendue, nombre de relevés). Il ne dit pas qu'une
 * chose en cause une autre, et ne pose aucun seuil.
 */
export const MAX_SLEEP_SENSORS = 6;
/** Une nuit dont moins de la moitié des relevés attendus existe n'est pas montrée : elle dirait peu de chose. */
export const MIN_NIGHT_COVERAGE = 0.5;
const BUCKET_MINUTES = 5;

export type SleepEnvironmentSettings = { enabled: boolean; entityIds: string[] };

export const sleepEnvironmentSchema = z.object({
  enabled: z.boolean(),
  entityIds: z
    .array(
      z
        .string()
        .regex(/^sensor\.[a-z0-9_]+$/)
        .max(255),
    )
    .max(MAX_SLEEP_SENSORS)
    .transform((ids) => [...new Set(ids)]),
});

export async function getSleepEnvironment(db: Queryable): Promise<SleepEnvironmentSettings> {
  const row = (await db.query<{ enabled: boolean; entity_ids: string[] }>(`SELECT enabled, entity_ids FROM health_sleep_environment`))
    .rows[0];
  return { enabled: row?.enabled ?? false, entityIds: row?.entity_ids ?? [] };
}

/** Activer, couper, ou changer les capteurs désignés. Seul un capteur dont Alex garde déjà l'historique peut l'être. */
export async function saveSleepEnvironment(db: Queryable, input: z.input<typeof sleepEnvironmentSchema>, actor: Actor): Promise<void> {
  const data = sleepEnvironmentSchema.parse(input);
  if (data.enabled && !data.entityIds.length) throw new AppError("INVALID_INPUT", "choisis au moins un capteur de la chambre");
  await withTransaction(db, async (client) => {
    if (data.entityIds.length) {
      const known = await client.query(`SELECT 1 FROM home_sensor_tracking WHERE entity_id = ANY($1::text[])`, [data.entityIds]);
      if (known.rowCount !== data.entityIds.length) {
        throw new AppError("INVALID_INPUT", "un de ces capteurs n'a pas d'historique : choisis-le d'abord dans Maison");
      }
    }
    await client.query(
      `INSERT INTO health_sleep_environment (id, enabled, entity_ids) VALUES (true, $1, $2)
       ON CONFLICT (id) DO UPDATE SET enabled = EXCLUDED.enabled, entity_ids = EXCLUDED.entity_ids, updated_at = now()`,
      [data.enabled, data.entityIds],
    );
    await emitEvent(client, { type: "health.record_changed", actor, payload: { part: "sleep_environment", action: "updated" } });
  });
}

export type NightEnvironment = {
  day: string;
  asleepHours: number;
  /** Par capteur : ce qui a été relevé entre le coucher et le réveil. Un capteur sans assez de relevés cette nuit-là est absent. */
  sensors: Record<string, { mean: number; min: number; max: number; readings: number; expected: number }>;
};

export type SleepEnvironmentReport = {
  nights: NightEnvironment[];
  /** Nuits de la période sans heure de coucher ou de réveil : écartées, leurs heures ne sont pas inventées. */
  withoutWindow: number;
  /** Nuits avec des heures, mais sans assez de relevés d'aucun capteur. */
  withoutReadings: number;
};

/**
 * Rapproche des nuits (déjà déchiffrées par l'appelant, dans la zone santé) et
 * les relevés des capteurs désignés. Fonction de lecture : n'écrit rien.
 */
export async function sleepEnvironmentReport(
  db: Queryable,
  nights: readonly { day: string; value: SleepValue }[],
  entityIds: readonly string[],
): Promise<SleepEnvironmentReport> {
  const windows: { key: string; from: Date; to: Date; asleepHours: number }[] = [];
  let withoutWindow = 0;
  for (const night of nights) {
    const from = night.value.start ? new Date(night.value.start) : null;
    const to = night.value.end ? new Date(night.value.end) : null;
    const hours = from && to ? (to.getTime() - from.getTime()) / 3_600_000 : 0;
    // Une fenêtre absente, inversée ou de plus de 16 heures n'est pas une nuit lisible.
    if (!from || !to || Number.isNaN(hours) || hours <= 0 || hours > 16) {
      withoutWindow++;
      continue;
    }
    windows.push({ key: night.day, from, to, asleepHours: night.value.asleepHours });
  }
  const stats = await windowStats(db, entityIds, windows);
  const report: SleepEnvironmentReport = { nights: [], withoutWindow, withoutReadings: 0 };
  for (const w of windows) {
    const expected = Math.max(1, Math.floor((w.to.getTime() - w.from.getTime()) / (BUCKET_MINUTES * 60_000)));
    const sensors: NightEnvironment["sensors"] = {};
    for (const s of stats) {
      if (s.key !== w.key || s.readings / expected < MIN_NIGHT_COVERAGE) continue;
      sensors[s.entityId] = { mean: s.mean, min: s.min, max: s.max, readings: s.readings, expected };
    }
    if (Object.keys(sensors).length) report.nights.push({ day: w.key, asleepHours: w.asleepHours, sensors });
    else report.withoutReadings++;
  }
  report.nights.sort((a, b) => b.day.localeCompare(a.day));
  return report;
}
