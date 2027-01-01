import { ARCHIVE_BATCH_MAX_BYTES } from "@/domains/sport/strava-archive-import";
import { ownerAction } from "@/server/actions";
import { failure, json } from "@/server/http";

/**
 * POST /api/sport/importer/archive { entries } — un lot d'activités de l'archive Strava, chacune avec le fichier
 * de sa trace. Le `.zip` lui-même reste sur l'appareil : le navigateur l'ouvre et envoie par lots.
 * Action `sport.strava_archive.import`.
 */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    return json(await ownerAction(request, "sport.strava_archive.import", (body) => body, { maxBytes: ARCHIVE_BATCH_MAX_BYTES }));
  } catch (error) {
    return failure(error);
  }
}
