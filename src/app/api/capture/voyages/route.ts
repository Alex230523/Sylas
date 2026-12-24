import { AppError } from "@/lib/errors";
import { runAction } from "@/actions/run";
import { authenticateCaptureToken } from "@/domains/tasks/capture";
import { depositInputSchema, noteDepositFailure } from "@/domains/travel/pin-traveler-deposits";
import { failure, json, readJson, requestMeta } from "@/server/http";
import { allowRequest } from "@/server/rate-limit";
import { getPool } from "@/server/runtime";

/**
 * POST /api/capture/voyages — l'agent du Mac dépose les exports Pin Traveler
 * du dossier surveillé (`mac/voyages/agent.py`).
 *
 *   Authorization: Bearer sylas_cap_…   (jeton de portée « Voyages »)
 *   Corps JSON : { "files": [{ "name": "userPins.csv", "text": "…" }, …] }
 *
 * Le jeton ne permet QUE ce dépôt (action `travel.import.deposit`) : il ne lit
 * rien et n'écrit aucun lieu. Le dépôt attend Alex dans « Sources et
 * imports ». La réponse ne répète aucun contenu.
 */
export const dynamic = "force-dynamic";

const MAX_BYTES = 25 * 1024 * 1024;

export async function POST(request: Request) {
  try {
    const token = /^Bearer\s+(\S+)$/i.exec(request.headers.get("authorization") ?? "")?.[1] ?? "";
    const owner = token ? await authenticateCaptureToken(getPool(), token, "voyages") : null;
    if (!owner) throw new AppError("UNAUTHENTICATED", "jeton absent, révoqué, ou sans la portée « Voyages »");
    if (!allowRequest(`capture-voyages:${owner.id}`, 12, 60_000)) throw new AppError("RATE_LIMITED", "trop d'envois en une minute");
    try {
      const body = await readJson(request, depositInputSchema, MAX_BYTES);
      const receipt = await runAction(
        getPool(),
        { kind: "token", scope: "voyages", tokenId: owner.id },
        "travel.import.deposit",
        body,
        requestMeta(request),
      );
      return json({ ok: true, ...receipt }, { status: receipt.duplicate ? 200 : 201 });
    } catch (error) {
      // L'état du dossier surveillé dit pourquoi le dernier dépôt a été refusé — jamais ce qu'il contenait.
      await noteDepositFailure(
        getPool(),
        error instanceof AppError && error.message ? error.message : "fichier illisible ou trop volumineux",
      ).catch(() => undefined);
      throw error;
    }
  } catch (error) {
    return failure(error);
  }
}
