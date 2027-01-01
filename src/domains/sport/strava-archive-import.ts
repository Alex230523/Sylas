import { z } from "zod";
import type { Actor } from "../../lib/audit/audit";
import type { Keyring } from "../../lib/crypto/field-encryption";
import type { Queryable } from "../../lib/db";
import { normalizeSport } from "./format";
import { parseTrackFile, type TrackPoint } from "./tracks";
import { importStravaArchive, type ArchiveImportResult } from "./treks";

/**
 * L'archive Strava déposée dans la page (31/12/2026). Le `.zip` pèse souvent plusieurs centaines de Mo : il ne
 * quitte pas l'appareil d'Alex. Le navigateur l'ouvre, lit `activities.csv` et envoie les activités par petits
 * lots, chacune avec le fichier de sa trace. Ici, un lot : SYLAS relit les traces et écrit, comme la commande
 * `npm run import:strava`. Rejouable : rien n'est doublé.
 */
export const ARCHIVE_BATCH_MAX = 25;
/** Un fichier de trace de l'archive, décodé. Au-delà, l'activité est importée sans sa trace. */
export const ARCHIVE_TRACK_MAX_BYTES = 12 * 1024 * 1024;
/** Le lot entier, en JSON (les traces y sont en base64). */
export const ARCHIVE_BATCH_MAX_BYTES = 16 * 1024 * 1024;

const count = (max: number) => z.number().finite().min(0).max(max).nullable();
const activitySchema = z.strictObject({
  stravaId: z.string().regex(/^\d{1,20}$/),
  name: z.string().trim().min(1).max(120),
  /** Le type écrit par Strava ; le sport en est tiré ici, jamais reçu. */
  type: z.string().trim().min(1).max(60),
  description: z.string().max(4000).nullable(),
  startedAt: z.iso.datetime(),
  elapsedSeconds: count(10_000_000),
  movingSeconds: count(10_000_000),
  distanceM: count(10_000_000),
  elevationGainM: count(100_000),
  calories: count(1_000_000),
  temperatureC: z.number().finite().min(-90).max(70).nullable(),
});

export const archiveBatchInput = z.strictObject({
  entries: z
    .array(
      z.strictObject({
        activity: activitySchema,
        file: z
          .strictObject({
            name: z
              .string()
              .max(255)
              .regex(/\.(?:gpx|tcx|fit)(?:\.gz)?$/i),
            data: z.base64().max(Math.ceil((ARCHIVE_TRACK_MAX_BYTES * 4) / 3) + 4),
          })
          .nullable(),
      }),
    )
    .min(1)
    .max(ARCHIVE_BATCH_MAX),
});

export type ArchiveBatchResult = ArchiveImportResult & { unreadable: number };

export async function importArchiveBatch(
  db: Queryable,
  keyring: Keyring,
  input: z.input<typeof archiveBatchInput>,
  actor: Actor,
): Promise<ArchiveBatchResult> {
  const data = archiveBatchInput.parse(input);
  let unreadable = 0;
  const entries = data.entries.map(({ activity, file }) => {
    let points: TrackPoint[] | null = null;
    if (file) {
      try {
        points = parseTrackFile(file.name, new Uint8Array(Buffer.from(file.data, "base64")));
      } catch {
        points = null;
      }
      // Une trace illisible n'empêche pas l'activité d'entrer : elle est comptée et dite à Alex.
      if (!points || points.length < 2) {
        points = null;
        unreadable += 1;
      }
    }
    return {
      activity: { ...activity, sport: normalizeSport(activity.type), startedAt: new Date(activity.startedAt), filename: null },
      points,
    };
  });
  return { ...(await importStravaArchive(db, keyring, entries, actor)), unreadable };
}
