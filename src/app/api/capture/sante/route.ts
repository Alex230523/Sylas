import { AppError } from "@/lib/errors";
import { ingestHealthExport } from "@/domains/sport/apple-health";
import { authenticateCaptureToken } from "@/domains/tasks/capture";
import { failure, json, readUpload } from "@/server/http";
import { allowRequest } from "@/server/rate-limit";
import { getKeyring, getPool } from "@/server/runtime";

/**
 * POST /api/capture/sante — envois de Health Auto Export (app iOS, ADR 0028).
 *
 *   Authorization: Bearer sylas_cap_…   (jeton de portée « sante »)
 *   Corps JSON : { "data": { "workouts": [ … ], "metrics": [ … ] } }
 *
 * Le jeton ne permet QUE d'ajouter des séances et des mesures : jamais de
 * lire quoi que ce soit. 60 envois par minute au plus (l'app découpe un gros
 * historique en lots), 10 Mo par envoi (sans les tracés GPS, à couper dans
 * l'app). Les mesures sont chiffrées dès la réception (module Santé).
 */
export const dynamic = "force-dynamic";

const MAX_BYTES = 10 * 1024 * 1024;

export async function POST(request: Request) {
  try {
    const token = /^Bearer\s+(\S+)$/i.exec(request.headers.get("authorization") ?? "")?.[1] ?? "";
    const owner = token ? await authenticateCaptureToken(getPool(), token, "sante") : null;
    if (!owner) throw new AppError("UNAUTHENTICATED", "jeton absent, révoqué, ou sans la portée « Apple Santé »");
    if (!allowRequest(`capture-sante:${owner.id}`, 60, 60_000)) throw new AppError("RATE_LIMITED", "trop d'envois en une minute");
    const upload = await readUpload(request, MAX_BYTES);
    const text = upload.file?.bytes.toString("utf8").trim() ?? "";
    if (!text) throw new AppError("INVALID_INPUT", "envoi vide");
    let body: unknown;
    try {
      body = JSON.parse(text);
    } catch {
      throw new AppError("INVALID_INPUT", "le corps n'est pas du JSON : choisis le format JSON dans Health Auto Export");
    }
    const receipt = await ingestHealthExport(getPool(), getKeyring(), body, {
      automation: request.headers.get("automation-name"),
      actor: "owner",
    });
    return json({ ok: true, ...receipt }, { status: 200 });
  } catch (error) {
    return failure(error);
  }
}
