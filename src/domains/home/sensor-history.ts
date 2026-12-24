import { z } from "zod";
import { audit, type Actor } from "../../lib/audit/audit";
import { withTransaction, type Queryable } from "../../lib/db";
import { AppError } from "../../lib/errors";
import { emitEvent } from "../../lib/events/events";
import { TIME_ZONE } from "../../lib/time";
import { isEntityId, type RawState } from "./format";

/**
 * Historique des capteurs d'ambiance choisis par Alex (ADR 0059) : SYLAS ne
 * gardait que l'état du moment. Ici, un relevé par tranche de 5 minutes pour
 * les seuls capteurs suivis, gardé un nombre de jours réglable, puis effacé.
 *
 * Ce qui n'entre JAMAIS dans une série : présence, position, caméra, son
 * enregistré, serrure, alarme, détecteur d'ouverture. Seulement des capteurs
 * numériques d'ambiance (`AMBIENT_CLASSES`). Aucun seuil de santé n'est posé :
 * la page montre des valeurs, pas un avis.
 */
export const AMBIENT_CLASSES = {
  temperature: "Température",
  humidity: "Humidité",
  carbon_dioxide: "CO₂",
  pm25: "Particules fines (PM2,5)",
  pm10: "Particules (PM10)",
  pm1: "Particules très fines (PM1)",
  volatile_organic_compounds: "Composés organiques volatils",
  volatile_organic_compounds_parts: "Composés organiques volatils",
  illuminance: "Lumière",
  sound_pressure: "Niveau sonore",
  atmospheric_pressure: "Pression",
} as const;
export type AmbientClass = keyof typeof AMBIENT_CLASSES;
export const isAmbientClass = (value: string | undefined): value is AmbientClass => !!value && value in AMBIENT_CLASSES;

/** Au plus 20 capteurs suivis : 20 × 288 relevés par jour restent légers, même sur un an. */
export const MAX_TRACKED_SENSORS = 20;
export const DEFAULT_HISTORY_DAYS = 90;
const BUCKET_MS = 5 * 60_000;

export type TrackedSensor = {
  entityId: string;
  deviceClass: AmbientClass;
  unit: string;
  name: string;
  room: string | null;
  trackedSince: Date;
  stoppedAt: Date | null;
  readings: number;
  last: { at: Date; value: number } | null;
};

/** Valeur numérique d'un état de Home Assistant ; `null` pour « unavailable », « unknown » ou un texte. */
export function numericState(state: string): number | null {
  const text = state.trim();
  if (!/^-?\d+(\.\d+)?$/.test(text)) return null;
  const value = Number(text);
  return Number.isFinite(value) && Math.abs(value) <= 1e9 ? value : null;
}

/** Début de la tranche de 5 minutes d'un instant. */
export const bucketOf = (at: Date): Date => new Date(Math.floor(at.getTime() / BUCKET_MS) * BUCKET_MS);

export const trackSensorSchema = z.object({ entityId: z.string().max(255) });
export const stopTrackingSchema = z.object({ entityId: z.string().max(255), erase: z.boolean() });
export const historyDaysSchema = z.object({ days: z.number().int().min(7).max(730) });

/** Suivre un capteur d'ambiance connu de la copie de la maison. Un capteur arrêté reprend, avec son historique. */
export async function trackSensor(db: Queryable, input: z.input<typeof trackSensorSchema>, actor: Actor): Promise<void> {
  const { entityId } = trackSensorSchema.parse(input);
  if (!isEntityId(entityId)) throw new AppError("NOT_FOUND", "appareil inconnu : relis la maison");
  await withTransaction(db, async (client) => {
    const entity = (
      await client.query<{ name: string; area: string | null; attributes: { deviceClass?: string; unit?: string } }>(
        `SELECT name, area, attributes FROM home_entities WHERE entity_id = $1 AND domain = 'sensor'`,
        [entityId],
      )
    ).rows[0];
    if (!entity) throw new AppError("NOT_FOUND", "capteur inconnu : relis la maison");
    const { deviceClass, unit } = entity.attributes ?? {};
    if (!isAmbientClass(deviceClass))
      throw new AppError("INVALID_INPUT", "ce capteur ne mesure pas l'ambiance d'une pièce : il n'est pas historisé");
    if (!unit) throw new AppError("INVALID_INPUT", "ce capteur n'annonce pas d'unité : il n'est pas historisé");
    const existing = (
      await client.query<{ unit: string }>(`SELECT unit FROM home_sensor_tracking WHERE entity_id = $1 FOR UPDATE`, [entityId])
    ).rows[0];
    if (existing && existing.unit !== unit) {
      throw new AppError("CONFLICT", `ce capteur mesurait en ${existing.unit} : efface son historique avant de le suivre en ${unit}`);
    }
    const active = (
      await client.query<{ n: number }>(
        `SELECT count(*)::int AS n FROM home_sensor_tracking WHERE stopped_at IS NULL AND entity_id <> $1`,
        [entityId],
      )
    ).rows[0]!.n;
    if (active >= MAX_TRACKED_SENSORS)
      throw new AppError("INVALID_INPUT", `${MAX_TRACKED_SENSORS} capteurs suivis au plus : arrêtes-en un d'abord`);
    await client.query(
      `INSERT INTO home_sensor_tracking (entity_id, device_class, unit, name, room) VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (entity_id) DO UPDATE SET stopped_at = NULL, name = EXCLUDED.name, room = EXCLUDED.room`,
      [entityId, deviceClass, unit, entity.name, entity.area],
    );
    await emitEvent(client, { type: "home.sensor_history_changed", actor, payload: { action: "tracked" } });
  });
}

/**
 * Arrêter le relevé d'un capteur. `erase: false` garde l'historique (plus rien
 * ne s'ajoute, il s'efface à son âge) ; `erase: true` l'efface tout de suite.
 * Un capteur arrêté ne reprend jamais seul.
 */
export async function stopTracking(db: Queryable, input: z.input<typeof stopTrackingSchema>, actor: Actor): Promise<void> {
  const { entityId, erase } = stopTrackingSchema.parse(input);
  await withTransaction(db, async (client) => {
    const result = erase
      ? await client.query(`DELETE FROM home_sensor_tracking WHERE entity_id = $1`, [entityId])
      : await client.query(`UPDATE home_sensor_tracking SET stopped_at = coalesce(stopped_at, now()) WHERE entity_id = $1`, [entityId]);
    if (!result.rowCount) throw new AppError("NOT_FOUND", "ce capteur n'est pas suivi");
    await emitEvent(client, { type: "home.sensor_history_changed", actor, payload: { action: erase ? "erased" : "stopped" } });
    if (erase) await audit(client, { actor, action: "home.sensor_history_erased", details: {} });
  });
}

export async function getHistoryDays(db: Queryable): Promise<number> {
  return (await db.query<{ d: number }>(`SELECT sensor_history_days AS d FROM home_settings`)).rows[0]?.d ?? DEFAULT_HISTORY_DAYS;
}

/** Changer la durée de garde ; ce qui est plus vieux s'efface au prochain relevé. */
export async function setHistoryDays(db: Queryable, input: z.input<typeof historyDaysSchema>, actor: Actor): Promise<void> {
  const { days } = historyDaysSchema.parse(input);
  await withTransaction(db, async (client) => {
    await client.query(`UPDATE home_settings SET sensor_history_days = $1, updated_at = now()`, [days]);
    await emitEvent(client, { type: "home.sensor_history_changed", actor, payload: { action: "retention" } });
    await audit(client, { actor, action: "home.settings_saved", details: { fields: ["sensorHistoryDays"] } });
  });
}

/**
 * Relève les capteurs suivis dans les états que le connecteur vient de lire
 * (appelé par `replaceSnapshot`, dans sa transaction) puis efface ce qui a
 * dépassé la durée de garde.
 *
 * - un relevé par tranche de 5 minutes : relire la maison deux fois ne double rien ;
 * - « unavailable », « unknown » ou un texte : pas de relevé, donc un trou
 *   visible dans la courbe, jamais un zéro ni la dernière valeur recopiée ;
 * - une unité différente de celle du choix : pas de relevé (rien n'est converti).
 */
export async function recordReadings(
  db: Queryable,
  states: readonly RawState[],
  now: Date = new Date(),
): Promise<{ recorded: number; purged: number }> {
  const tracked = (
    await db.query<{ entity_id: string; unit: string }>(`SELECT entity_id, unit FROM home_sensor_tracking WHERE stopped_at IS NULL`)
  ).rows;
  let recorded = 0;
  if (tracked.length) {
    const byId = new Map(states.map((s) => [s.entity_id, s]));
    const bucket = bucketOf(now);
    for (const t of tracked) {
      const state = byId.get(t.entity_id);
      const value = state && typeof state.state === "string" ? numericState(state.state) : null;
      if (value === null || state!.attributes?.unit_of_measurement !== t.unit) continue;
      const inserted = await db.query(
        `INSERT INTO home_sensor_readings (entity_id, measured_at, value) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING`,
        [t.entity_id, bucket, value],
      );
      recorded += inserted.rowCount ?? 0;
    }
  }
  const purged = await db.query(
    `DELETE FROM home_sensor_readings WHERE measured_at < $1::timestamptz - make_interval(days => (SELECT sensor_history_days FROM home_settings))`,
    [now],
  );
  return { recorded, purged: purged.rowCount ?? 0 };
}

export async function listTrackedSensors(db: Queryable): Promise<TrackedSensor[]> {
  const rows = (
    await db.query<{
      entity_id: string;
      device_class: AmbientClass;
      unit: string;
      name: string;
      room: string | null;
      tracked_since: Date;
      stopped_at: Date | null;
      readings: number;
      last_at: Date | null;
      last_value: number | null;
    }>(
      `SELECT t.entity_id, t.device_class, t.unit, t.name, t.room, t.tracked_since, t.stopped_at,
              (SELECT count(*)::int FROM home_sensor_readings r WHERE r.entity_id = t.entity_id) AS readings,
              l.measured_at AS last_at, l.value AS last_value
         FROM home_sensor_tracking t
         LEFT JOIN LATERAL (
           SELECT measured_at, value FROM home_sensor_readings r WHERE r.entity_id = t.entity_id ORDER BY measured_at DESC LIMIT 1
         ) l ON true
        ORDER BY t.room NULLS LAST, t.name`,
    )
  ).rows;
  return rows.map((r) => ({
    entityId: r.entity_id,
    deviceClass: r.device_class,
    unit: r.unit,
    name: r.name,
    room: r.room,
    trackedSince: r.tracked_since,
    stoppedAt: r.stopped_at,
    readings: r.readings,
    last: r.last_at && r.last_value !== null ? { at: r.last_at, value: r.last_value } : null,
  }));
}

export type DailyReading = { day: string; mean: number; min: number; max: number; readings: number };

/** Moyenne, minimum et maximum par jour (jour de Bruxelles) entre deux jours inclus. Un jour sans relevé est absent. */
export async function dailyReadings(db: Queryable, entityId: string, from: string, to: string): Promise<DailyReading[]> {
  return (
    await db.query<{ day: string; mean: number; min: number; max: number; readings: number }>(
      `SELECT (measured_at AT TIME ZONE $4)::date::text AS day, avg(value)::float8 AS mean, min(value)::float8 AS min,
              max(value)::float8 AS max, count(*)::int AS readings
         FROM home_sensor_readings
        WHERE entity_id = $1 AND (measured_at AT TIME ZONE $4)::date BETWEEN $2 AND $3
        GROUP BY 1 ORDER BY 1`,
      [entityId, from, to, TIME_ZONE],
    )
  ).rows;
}

/** Les dernières 24 heures d'un capteur : étendue et nombre de relevés (288 si rien ne manque). */
export async function lastDayRange(
  db: Queryable,
  entityId: string,
  now: Date = new Date(),
): Promise<{ min: number; max: number; readings: number } | null> {
  const row = (
    await db.query<{ min: number | null; max: number | null; readings: number }>(
      `SELECT min(value)::float8 AS min, max(value)::float8 AS max, count(*)::int AS readings
         FROM home_sensor_readings WHERE entity_id = $1 AND measured_at > $2::timestamptz - interval '24 hours' AND measured_at <= $2::timestamptz`,
      [entityId, now],
    )
  ).rows[0]!;
  return row.min === null || row.max === null ? null : { min: row.min, max: row.max, readings: row.readings };
}

/** Ce que l'historique occupe : nombre de relevés, octets sur le disque, durée de garde. */
export async function historyUsage(db: Queryable): Promise<{ readings: number; bytes: number; days: number }> {
  const row = (
    await db.query<{ readings: number; bytes: string }>(
      `SELECT (SELECT count(*)::int FROM home_sensor_readings) AS readings, pg_total_relation_size('home_sensor_readings')::text AS bytes`,
    )
  ).rows[0]!;
  return { readings: row.readings, bytes: Number(row.bytes), days: await getHistoryDays(db) };
}

export type WindowStats = { key: string; entityId: string; mean: number; min: number; max: number; readings: number };

/**
 * Moyenne, minimum et maximum de capteurs suivis sur des fenêtres de temps
 * données (des instants, sans rien savoir de ce qu'elles représentent). Une
 * fenêtre sans relevé pour un capteur est absente du résultat.
 */
export async function windowStats(
  db: Queryable,
  entityIds: readonly string[],
  windows: readonly { key: string; from: Date; to: Date }[],
): Promise<WindowStats[]> {
  if (!entityIds.length || !windows.length) return [];
  return (
    await db.query<{ key: string; entity_id: string; mean: number; min: number; max: number; readings: number }>(
      `SELECT w.key, r.entity_id, avg(r.value)::float8 AS mean, min(r.value)::float8 AS min, max(r.value)::float8 AS max, count(*)::int AS readings
         FROM unnest($2::text[], $3::timestamptz[], $4::timestamptz[]) AS w(key, t_from, t_to)
         JOIN home_sensor_readings r ON r.entity_id = ANY($1::text[]) AND r.measured_at >= w.t_from AND r.measured_at <= w.t_to
        GROUP BY w.key, r.entity_id ORDER BY w.key, r.entity_id`,
      [[...entityIds], windows.map((w) => w.key), windows.map((w) => w.from), windows.map((w) => w.to)],
    )
  ).rows.map((r) => ({ key: r.key, entityId: r.entity_id, mean: r.mean, min: r.min, max: r.max, readings: r.readings }));
}

export type HourlyReading = { hour: Date; mean: number; min: number; max: number; readings: number };

/**
 * Moyenne, minimum et maximum par heure sur les `hours` dernières heures (24 par
 * défaut, 72 au plus). Une heure sans relevé est absente : la courbe s'y interrompt.
 */
export async function hourlyReadings(db: Queryable, entityId: string, now: Date = new Date(), hours = 24): Promise<HourlyReading[]> {
  const span = Math.min(Math.max(Math.trunc(hours), 1), 72);
  return (
    await db.query<{ hour: Date; mean: number; min: number; max: number; readings: number }>(
      `SELECT date_trunc('hour', measured_at) AS hour, avg(value)::float8 AS mean, min(value)::float8 AS min,
              max(value)::float8 AS max, count(*)::int AS readings
         FROM home_sensor_readings
        WHERE entity_id = $1 AND measured_at > $2::timestamptz - make_interval(hours => $3) AND measured_at <= $2::timestamptz
        GROUP BY 1 ORDER BY 1`,
      [entityId, now, span],
    )
  ).rows;
}

/** Les heures pleines d'une fenêtre (la plus ancienne d'abord), pour placer les points et voir les trous. */
export function hourSlots(now: Date, hours = 24): Date[] {
  const last = Math.floor(now.getTime() / 3_600_000) * 3_600_000;
  return Array.from({ length: hours }, (_, i) => new Date(last - (hours - 1 - i) * 3_600_000));
}
