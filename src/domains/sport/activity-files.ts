import { z } from "zod";
import type { Actor } from "../../lib/audit/audit";
import type { Keyring } from "../../lib/crypto/field-encryption";
import { withTransaction, type Queryable } from "../../lib/db";
import { AppError } from "../../lib/errors";
import { emitEvent } from "../../lib/events/events";
import { SPORT_IDS, sportLabel, type Sport } from "./format";
import { parseTrackFile, trackStats } from "./tracks";
import { saveTrack } from "./treks";
import { saveDetail } from "./workout-detail";
import { insertWorkout } from "./workouts";

/**
 * Importer des courses (29/12/2026, demande d'Alex : « que l'app essaye de garder les infos par tous les
 * moyens ») : un fichier d'activité déposé par Alex (.gpx, .tcx, .fit, compressé ou non), exporté de Strava ou
 * d'une montre. Ce sont ses propres fichiers, pas l'API Strava : la règle des 7 jours ne s'applique pas
 * (ADR 0028), et rien ne part sur le réseau.
 *
 * Jamais de doublon : une séance du même sport qui commence à 15 minutes près (venue d'Apple Santé, de
 * l'archive ou d'une saisie) reçoit seulement ce qui lui manquait — la trace, la distance, le dénivelé.
 */

/** Taille d'un fichier d'activité : une sortie de plusieurs heures en .gpx pèse quelques Mo. */
export const ACTIVITY_FILE_MAX_BYTES = 12 * 1024 * 1024;

const EXTENSIONS = /\.(gpx|tcx|fit)(\.gz)?$/i;

export const activityFileInputSchema = z.object({
  name: z.string().trim().min(1).max(255),
  bytes: z.custom<Buffer>((value) => Buffer.isBuffer(value), "fichier attendu"),
  sport: z.enum(SPORT_IDS).default("running"),
});

export type ActivityFileResult = {
  /** Créée, rapprochée d'une séance venue d'ailleurs, ou déjà importée (mise à jour). */
  outcome: "created" | "merged" | "updated";
  workoutId: string;
  sport: Sport;
  startedAt: Date;
  distanceM: number;
  /** La trace a été gardée par cet import (faux : la séance en avait déjà une). */
  track: boolean;
};

export async function importActivityFile(
  db: Queryable,
  keyring: Keyring,
  input: z.input<typeof activityFileInputSchema>,
  actor: Actor,
  now = new Date(),
): Promise<ActivityFileResult> {
  const data = activityFileInputSchema.parse(input);
  if (!EXTENSIONS.test(data.name)) throw new AppError("INVALID_INPUT", "format non reconnu : dépose un fichier .gpx, .tcx ou .fit");
  if (data.bytes.length > ACTIVITY_FILE_MAX_BYTES) throw new AppError("TOO_LARGE");
  let points;
  try {
    points = parseTrackFile(data.name, new Uint8Array(data.bytes));
  } catch {
    throw new AppError("INVALID_INPUT", "fichier illisible : exporte-le de nouveau depuis Strava ou ta montre");
  }
  const stats = points.length >= 2 ? trackStats(points) : null;
  if (!stats) throw new AppError("INVALID_INPUT", "ce fichier ne contient pas de trace");
  const { startedAt, endedAt } = stats;
  if (!startedAt) throw new AppError("INVALID_INPUT", "ce fichier n'a pas d'heure : SYLAS ne peut pas dater la sortie");
  if (startedAt.getTime() > now.getTime() + 86_400_000 || startedAt.getFullYear() < 2000) {
    throw new AppError("INVALID_INPUT", "la date de ce fichier n'est pas plausible");
  }
  const distanceM = Math.round(stats.distanceM);
  const duration = endedAt ? Math.round((endedAt.getTime() - startedAt.getTime()) / 1000) : null;
  const gain = stats.elevationGainM === null ? null : Math.round(stats.elevationGainM);

  return withTransaction(db, async (client) => {
    const twin = (
      await client.query<{ item_id: string; source: string }>(
        `SELECT w.item_id, w.source FROM workouts w JOIN items i ON i.id = w.item_id
          WHERE w.sport = $1 AND i.archived_at IS NULL AND w.status = 'done'
            AND w.started_at BETWEEN $2::timestamptz - interval '15 minutes' AND $2::timestamptz + interval '15 minutes'
          ORDER BY abs(extract(epoch FROM w.started_at - $2::timestamptz)) LIMIT 1
          FOR UPDATE OF w`,
        [data.sport, startedAt],
      )
    ).rows[0];
    let workoutId: string;
    let outcome: ActivityFileResult["outcome"];
    if (twin) {
      workoutId = twin.item_id;
      outcome = twin.source === "file" ? "updated" : "merged";
      // Ce que la séance sait déjà (montre, Apple Santé) reste : le fichier ne fait que compléter.
      await client.query(
        `UPDATE workouts SET distance_m = coalesce(distance_m, $2), elevation_gain_m = coalesce(elevation_gain_m, $3),
                duration_seconds = coalesce(duration_seconds, $4), ended_at = coalesce(ended_at, $5) WHERE item_id = $1`,
        [workoutId, distanceM, gain, duration, endedAt],
      );
    } else {
      outcome = "created";
      workoutId = await insertWorkout(
        client,
        {
          sport: data.sport,
          activityName: sportLabel(data.sport),
          source: "file",
          status: "done",
          startedAt,
          endedAt,
          durationSeconds: duration !== null && duration > 0 && duration <= 172_800 ? duration : null,
          distanceM: distanceM > 0 && distanceM <= 2_000_000 ? distanceM : null,
          elevationGainM: gain !== null && gain <= 20_000 ? gain : null,
          indoor: false,
        },
        actor,
      );
      // Comme une séance arrivée seule : records, médailles et objectifs se mettent à jour.
      await emitEvent(client, {
        type: "sport.workout_recorded",
        actor,
        itemId: workoutId,
        payload: { source: "file", sport: data.sport, via: "file" },
      });
    }
    const hasTrack = (await client.query(`SELECT 1 FROM workout_tracks WHERE workout_item_id = $1`, [workoutId])).rowCount;
    const track = !hasTrack && (await saveTrack(client, keyring, workoutId, points, "file")) > 0;
    // Allure au kilomètre et cardio (31/12/2026) : aussi pour une séance déjà là, dont le fichier est redéposé.
    await saveDetail(client, keyring, workoutId, points, [], "file");
    await emitEvent(client, {
      type: "sport.activity_file_imported",
      actor,
      itemId: workoutId,
      payload: { outcome, sport: data.sport, track },
    });
    return { outcome, workoutId, sport: data.sport, startedAt, distanceM, track };
  });
}
