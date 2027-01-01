import { AppError } from "@/lib/errors";
import { formatCommute } from "@/domains/calendar/commute-format";
import { placeSignalSchema, recordPlaceSignal } from "@/domains/calendar/places";
import { authenticateCaptureToken } from "@/domains/tasks/capture";
import { failure, json, readJson } from "@/server/http";
import { allowRequest } from "@/server/rate-limit";
import { getPool } from "@/server/runtime";

/**
 * POST /api/capture/trajets — l'iPhone signale « je pars » ou « j'arrive » (ADR 0085). Une automatisation de
 * Raccourcis par lieu (« Quand j'arrive », « Quand je pars », sans confirmation) appelle cette adresse : Alex
 * n'a rien à faire. Un départ d'un lieu puis une arrivée dans un autre font un trajet mesuré.
 *
 *   Authorization: Bearer sylas_cap_…   (jeton de portée « trajets »)
 *   { "lieu": "Domicile", "sens": "depart" }      sens : « depart » ou « arrivee »
 *
 * Le jeton ne permet QUE cela : il ne lit rien, ni les lieux ni les trajets. Aucune position n'est envoyée :
 * SYLAS reçoit le nom d'un lieu qu'Alex a créé, et l'heure est celle de la réception.
 */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const token = /^Bearer\s+(\S+)$/i.exec(request.headers.get("authorization") ?? "")?.[1] ?? "";
    const owner = token ? await authenticateCaptureToken(getPool(), token, "trajets") : null;
    if (!owner) throw new AppError("UNAUTHENTICATED", "jeton absent, révoqué, ou sans la portée « Trajets »");
    if (!allowRequest(`capture-trajets:${owner.id}`, 30, 60_000)) throw new AppError("RATE_LIMITED", "trop de signaux en une minute");
    const input = await readJson(request, placeSignalSchema, 1024);
    const result = await recordPlaceSignal(getPool(), input, "owner", new Date());
    // La phrase ne nomme aucun lieu : elle peut s'afficher sur un écran verrouillé.
    const message = result.repeated ? "Déjà noté." : result.commute ? `Trajet noté : ${formatCommute(result.commute.seconds)}.` : "Noté.";
    return json({ ok: true, repeated: result.repeated, seconds: result.commute?.seconds ?? null, message });
  } catch (error) {
    return failure(error);
  }
}
