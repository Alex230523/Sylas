import { withTransaction, type Queryable } from "../../lib/db";
import type { Actor } from "../../lib/audit/audit";
import type { Keyring } from "../../lib/crypto/field-encryption";
import { emitEvent } from "../../lib/events/events";
import { localDate } from "../../lib/time";
import { saveDailyMetrics } from "../health/metrics";
import { saveObservations } from "../health/observations";
import { HEALTH_CONTEXT, open, seal } from "../health/secure";
import { MAX_IGNORED_DETAILS, parseHealthExport, type IgnoredDetail } from "./health-export";
import { saveDetail } from "./workout-detail";
import { saveTrack } from "./treks";
import { upsertHealthWorkouts } from "./workouts";

/**
 * Réception d'un envoi de Health Auto Export (POST /api/capture/sante, jeton
 * de portée « sante », ADR 0028) : séances rangées dans le journal du sport,
 * mesures chiffrées dans le module Santé, une ligne de réception sans contenu.
 * Tout ou rien, dans une transaction.
 */
export type HealthReceipt = {
  workouts: { created: number; updated: number; merged: number; duplicates: number };
  metrics: number;
  /** Observations horodatées nouvelles ou corrigées (ADR 0058) ; un renvoi identique compte zéro. */
  observations: number;
  ignored: number;
  /** Import de l'historique (`fillOnly`) : mesures du jour laissées de côté parce que ce jour avait déjà sa valeur. */
  alreadyThere: number;
  /** Phrase courte pour la réponse HTTP (l'app ne l'affiche pas, mais elle aide au réglage). */
  message: string;
};

/** Réceptions gardées 60 jours (centre des connecteurs, Réglages › Sport). */
export const RECEIPT_RETENTION_DAYS = 60;

export async function ingestHealthExport(
  db: Queryable,
  keyring: Keyring,
  body: unknown,
  options: {
    automation?: string | null;
    actor?: Actor;
    /**
     * Import de l'historique (export complet de l'app Santé) : une mesure du jour ne remplace jamais celle qui est
     * déjà là. L'envoi quotidien, lui, remplace (il porte la journée entière, dédoublonnée par Apple).
     */
    fillOnly?: boolean;
    /** Vérification à blanc : tout est calculé puis défait, rien n'est gardé (ni mesure, ni séance, ni réception). */
    dryRun?: boolean;
  } = {},
): Promise<HealthReceipt> {
  const actor = options.actor ?? "owner";
  const parsed = parseHealthExport(body);
  return withTransaction(db, async (client) => {
    // Un point de reprise, et non une erreur levée : appelée par la couche d'actions, cette fonction est déjà dans
    // la transaction de l'appelant, qui, elle, est validée (même raison que l'import d'un fichier de mesures).
    if (options.dryRun) await client.query(`SAVEPOINT health_export_dry_run`);
    let alreadyThere = 0;
    if (options.fillOnly && parsed.metrics.length) {
      const days = parsed.metrics.map((m) => m.day).sort();
      const present = new Set(
        (
          await client.query<{ kind: string; day: string }>(
            `SELECT kind, day::text AS day FROM health_metrics WHERE day BETWEEN $1 AND $2`,
            [days[0], days.at(-1)],
          )
        ).rows.map((r) => `${r.kind}|${r.day}`),
      );
      const missing = parsed.metrics.filter((m) => !present.has(`${m.kind}|${m.day}`));
      alreadyThere = parsed.metrics.length - missing.length;
      parsed.metrics = missing;
    }
    const workouts = await upsertHealthWorkouts(client, parsed.workouts, actor);
    // Section Trek : température et route d'une séance de plein air. Une trace déjà là (archive Strava) n'est pas remplacée.
    for (const w of parsed.workouts) {
      if (w.temperatureC === null && !w.route && !w.heartSamples.length) continue;
      const id = (
        await client.query<{ item_id: string }>(`SELECT item_id FROM workouts WHERE health_workout_id = $1 OR $1 = ANY(health_alias_ids)`, [
          w.healthId,
        ])
      ).rows[0]?.item_id;
      if (!id) continue;
      if (w.temperatureC !== null) await client.query(`UPDATE workouts SET temperature_c = $2 WHERE item_id = $1`, [id, w.temperatureC]);
      const hasTrack = (await client.query(`SELECT 1 FROM workout_tracks WHERE workout_item_id = $1`, [id])).rowCount;
      if (w.route && !hasTrack) await saveTrack(client, keyring, id, w.route, "apple_health");
      // Allure au kilomètre et cardio : calculés ici, tant que les heures des points sont là (31/12/2026).
      if (w.route || w.heartSamples.length) await saveDetail(client, keyring, id, w.route ?? [], w.heartSamples, "apple_health");
    }
    const metrics = await saveDailyMetrics(client, keyring, parsed.metrics);
    // Après les mesures du jour : le poids du jour suit alors les pesées gardées (une pesée retirée ne revient pas).
    const observed = await saveObservations(client, keyring, parsed.observations, "apple_health");
    const observations = observed.created + observed.updated;
    // Une pesée est à la fois le poids du jour et une observation : dans le compte de l'envoi, elle ne vaut qu'une fois.
    const weighInDays = new Set(parsed.observations.filter((o) => o.kind === "weight").map((o) => localDate(o.measuredAt)));
    const countedTwice = observed.kinds.includes("weight")
      ? Math.min(observations, parsed.metrics.filter((m) => m.kind === "weight" && weighInDays.has(m.day)).length)
      : 0;
    // Une observation qu'Alex a retirée et que la source renvoie : dite à part, sans sa sorte.
    const ignoredDetails: IgnoredDetail[] = [
      ...parsed.ignoredDetails,
      ...(observed.refused ? [{ name: "observations", reason: "removed" as const, unit: null, count: observed.refused }] : []),
    ].slice(0, MAX_IGNORED_DETAILS);
    const receiptId = (
      await client.query<{ id: string }>(
        `INSERT INTO apple_health_receipts (automation, workouts_created, workouts_updated, metrics_saved, ignored)
         VALUES ($1, $2, $3, $4, $5) RETURNING id::text AS id`,
        [
          options.automation?.slice(0, 120) || null,
          workouts.created + workouts.merged,
          workouts.updated,
          metrics + observations - countedTwice,
          parsed.ignored + observed.refused,
        ],
      )
    ).rows[0]!.id;
    // Le nom d'une mesure non gardée dit ce qu'Alex suit : chiffré, lu seulement dans la zone santé.
    if (ignoredDetails.length) {
      await client.query(`UPDATE apple_health_receipts SET ignored_details_encrypted = $2 WHERE id = $1`, [
        receiptId,
        seal(keyring, JSON.stringify(ignoredDetails), HEALTH_CONTEXT.receiptIgnored(receiptId)),
      ]);
    }
    await client.query(`DELETE FROM apple_health_receipts WHERE received_at < now() - make_interval(days => $1)`, [RECEIPT_RETENTION_DAYS]);
    await emitEvent(client, {
      type: "sport.health_received",
      actor,
      payload: { workouts: workouts.created + workouts.merged + workouts.updated, metrics, ignored: parsed.ignored },
    });
    if (metrics) {
      const kinds = [...new Set(parsed.metrics.map((m) => m.kind))].sort();
      await emitEvent(client, { type: "health.metrics_received", actor, payload: { count: metrics, kinds } });
    }
    if (observations) {
      await emitEvent(client, { type: "health.observations_received", actor, payload: { count: observations, kinds: observed.kinds } });
    }
    const parts = [
      workouts.created + workouts.merged ? `${workouts.created + workouts.merged} séance(s) nouvelle(s)` : "",
      workouts.updated ? `${workouts.updated} mise(s) à jour` : "",
      workouts.duplicates ? `${workouts.duplicates} en double (comptée(s) une fois)` : "",
      metrics ? `${metrics} mesure(s)` : "",
      observations ? `${observations} observation(s) horodatée(s)` : "",
    ].filter(Boolean);
    if (options.dryRun) await client.query(`ROLLBACK TO SAVEPOINT health_export_dry_run`);
    return {
      workouts: { created: workouts.created, updated: workouts.updated, merged: workouts.merged, duplicates: workouts.duplicates },
      metrics,
      observations,
      ignored: parsed.ignored + observed.refused,
      alreadyThere,
      message: parts.length ? `Reçu : ${parts.join(", ")}.` : "Reçu : rien de nouveau.",
    };
  });
}

export type ReceiptRow = {
  receivedAt: Date;
  automation: string | null;
  workoutsCreated: number;
  workoutsUpdated: number;
  metricsSaved: number;
  ignored: number;
};

export async function listReceipts(db: Queryable, limit = 10): Promise<ReceiptRow[]> {
  return (
    await db.query<{
      received_at: Date;
      automation: string | null;
      workouts_created: number;
      workouts_updated: number;
      metrics_saved: number;
      ignored: number;
    }>(
      `SELECT received_at, automation, workouts_created, workouts_updated, metrics_saved, ignored
         FROM apple_health_receipts ORDER BY received_at DESC LIMIT $1`,
      [limit],
    )
  ).rows.map((r) => ({
    receivedAt: r.received_at,
    automation: r.automation,
    workoutsCreated: r.workouts_created,
    workoutsUpdated: r.workouts_updated,
    metricsSaved: r.metrics_saved,
    ignored: r.ignored,
  }));
}

/**
 * Ce que le dernier envoi n'a pas gardé (nom de la mesure, raison, nombre), pour
 * la zone santé seulement. `null` : le dernier envoi a tout gardé, ou rien n'est arrivé.
 */
export async function lastIgnoredDetails(db: Queryable, keyring: Keyring): Promise<{ receivedAt: Date; details: IgnoredDetail[] } | null> {
  const row = (
    await db.query<{ id: string; received_at: Date; ignored_details_encrypted: string | null }>(
      `SELECT id::text AS id, received_at, ignored_details_encrypted FROM apple_health_receipts ORDER BY received_at DESC, id DESC LIMIT 1`,
    )
  ).rows[0];
  if (!row?.ignored_details_encrypted) return null;
  const details = JSON.parse(open(keyring, row.ignored_details_encrypted, HEALTH_CONTEXT.receiptIgnored(row.id))!) as IgnoredDetail[];
  return { receivedAt: row.received_at, details };
}
