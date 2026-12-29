import { AppError } from "@/lib/errors";
import { ACTIVITY_FILE_MAX_BYTES } from "@/domains/sport/activity-files";
import { ownerUploadAction } from "@/server/actions";
import { failure, json } from "@/server/http";

/**
 * POST /api/sport/importer (formulaire : `file`, `sport`) — importe une sortie depuis un fichier d'activité
 * (.gpx, .tcx, .fit). Action `sport.activity.import_file`. 4 Ko de marge : l'enveloppe du formulaire.
 */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const result = await ownerUploadAction(request, "sport.activity.import_file", ACTIVITY_FILE_MAX_BYTES + 4096, ({ file, fields }) => {
      if (!file) throw new AppError("INVALID_INPUT", "Aucun fichier reçu.");
      return { name: file.name, bytes: file.bytes, sport: fields.sport || undefined };
    });
    return json(result, { status: 201 });
  } catch (error) {
    return failure(error);
  }
}
