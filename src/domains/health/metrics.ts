import { randomUUID } from "node:crypto";
import { withTransaction, type Queryable } from "../../lib/db";
import type { Keyring } from "../../lib/crypto/field-encryption";
import { HEALTH_CONTEXT, open, seal } from "./secure";
import type { DailyMetric, MetricKind, SleepValue } from "./measures";

/**
 * Mesures d'Apple Santé (lot 5, ADR 0024 et 0028) : une valeur par jour et
 * par mesure, CHIFFRÉE (contexte « health:metric:<id>:value »). Seuls le type
 * de mesure et le jour sont en clair : un dump dit « une pesée le 3 décembre »,
 * jamais le poids.
 *
 * Qui lit en clair : la zone santé (/sante/mesures, connexion récente) et le
 * worker (forme du jour, habitudes cochées seules). Les fonctions sans
 * trousseau ne rendent que des jours.
 */
export type MetricPoint<T = number> = { day: string; value: T };

type StoredValue = number | SleepValue;

/**
 * Enregistre des mesures : chaque valeur REMPLACE celle du même jour (un envoi
 * d'Apple Santé contient la journée entière). Retourne le nombre de valeurs
 * écrites. Le contexte de chiffrement suit la ligne : une mise à jour garde
 * l'identifiant de la ligne existante.
 */
export async function saveDailyMetrics(db: Queryable, keyring: Keyring, metrics: readonly DailyMetric[]): Promise<number> {
  if (!metrics.length) return 0;
  return withTransaction(db, async (client) => {
    let saved = 0;
    for (const metric of metrics) {
      const existing = (
        await client.query<{ id: string }>(`SELECT id FROM health_metrics WHERE kind = $1 AND day = $2 FOR UPDATE`, [
          metric.kind,
          metric.day,
        ])
      ).rows[0];
      const id = existing?.id ?? randomUUID();
      const sealed = seal(keyring, JSON.stringify({ v: metric.value }), HEALTH_CONTEXT.metricValue(id))!;
      if (existing) {
        await client.query(`UPDATE health_metrics SET value_encrypted = $2, received_at = now() WHERE id = $1`, [id, sealed]);
      } else {
        await client.query(`INSERT INTO health_metrics (id, kind, day, value_encrypted) VALUES ($1, $2, $3, $4)`, [
          id,
          metric.kind,
          metric.day,
          sealed,
        ]);
      }
      saved++;
    }
    return saved;
  });
}

/** Valeurs déchiffrées d'une mesure entre deux jours inclus, du plus ancien au plus récent. */
export async function readMetric<K extends MetricKind>(
  db: Queryable,
  keyring: Keyring,
  kind: K,
  from: string,
  to: string,
): Promise<MetricPoint<K extends "sleep" ? SleepValue : number>[]> {
  const rows = (
    await db.query<{ id: string; day: string; value_encrypted: string }>(
      `SELECT id, day::text AS day, value_encrypted FROM health_metrics WHERE kind = $1 AND day BETWEEN $2 AND $3 ORDER BY day`,
      [kind, from, to],
    )
  ).rows;
  return rows.map((r) => {
    const parsed = JSON.parse(open(keyring, r.value_encrypted, HEALTH_CONTEXT.metricValue(r.id))!) as { v: StoredValue };
    return { day: r.day, value: parsed.v as K extends "sleep" ? SleepValue : number };
  });
}

/** Heures de sommeil par nuit (pour la forme du jour et les habitudes). */
export async function readSleepHours(db: Queryable, keyring: Keyring, from: string, to: string): Promise<MetricPoint[]> {
  return (await readMetric(db, keyring, "sleep", from, to)).map((p) => ({ day: p.day, value: p.value.asleepHours }));
}

/** Dernier jour reçu pour chaque mesure, SANS valeur (écrans hors de la zone santé, réglages). */
export async function metricCoverage(db: Queryable): Promise<{ kind: MetricKind; lastDay: string; days: number }[]> {
  return (
    await db.query<{ kind: MetricKind; last_day: string; days: number }>(
      `SELECT kind, max(day)::text AS last_day, count(*)::int AS days FROM health_metrics GROUP BY kind ORDER BY kind`,
    )
  ).rows.map((r) => ({ kind: r.kind, lastDay: r.last_day, days: r.days }));
}
