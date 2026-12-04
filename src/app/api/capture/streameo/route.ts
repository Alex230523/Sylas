import { AppError } from "@/lib/errors";
import { ingestPlayback } from "@/domains/streameo/watch";
import { authenticateCaptureToken } from "@/domains/tasks/capture";
import { failure, json, readUpload } from "@/server/http";
import { allowRequest } from "@/server/rate-limit";
import { getPool } from "@/server/runtime";
import { STREAMEO_MAX_BYTES } from "../../../../../packages/contrat-sylas/streameo";

/**
 * POST /api/capture/streameo — événements de lecture envoyés par Streameo
 * (contrat Streameo v1, packages/contrat-sylas/streameo.ts, ADR 0035).
 *
 *   Authorization: Bearer sylas_cap_…   (jeton de portée « streameo »)
 *   Corps JSON : { "events": [ { id, type, at, profile, media, positionSeconds } ] }
 *
 * Le jeton ne permet QUE d'envoyer ces événements : jamais de lire quoi que ce
 * soit. 120 envois par minute, 256 Ko, 100 événements par envoi ; un événement
 * déjà reçu (même identifiant) est compté « en double » et ignoré.
 */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const token = /^Bearer\s+(\S+)$/i.exec(request.headers.get("authorization") ?? "")?.[1] ?? "";
    const owner = token ? await authenticateCaptureToken(getPool(), token, "streameo") : null;
    if (!owner) throw new AppError("UNAUTHENTICATED", "jeton absent, révoqué, ou sans la portée « Streameo »");
    if (!allowRequest(`capture-streameo:${owner.id}`, 120, 60_000)) throw new AppError("RATE_LIMITED", "trop d'envois en une minute");
    const upload = await readUpload(request, STREAMEO_MAX_BYTES);
    const text = upload.file?.bytes.toString("utf8").trim() ?? "";
    if (!text) throw new AppError("INVALID_INPUT", "envoi vide");
    let body: unknown;
    try {
      body = JSON.parse(text);
    } catch {
      throw new AppError("INVALID_INPUT", "le corps n'est pas du JSON");
    }
    return json(await ingestPlayback(getPool(), body, "connector:streameo"), { status: 200 });
  } catch (error) {
    return failure(error);
  }
}
