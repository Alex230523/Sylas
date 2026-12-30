import { z } from "zod";
import { AppError } from "@/lib/errors";
import { consumableCount, getConsumable, moveConsumable } from "@/domains/inventory/consumables";
import { authenticateCaptureToken } from "@/domains/tasks/capture";
import { failure, json, readJson } from "@/server/http";
import { allowRequest } from "@/server/rate-limit";
import { getPool } from "@/server/runtime";

/**
 * POST /api/capture/consommable — le bouton physique d'un consommable (30/12/2026) : un bouton connecté (Home
 * Assistant), une étiquette NFC ou un Raccourci iOS dit « j'en entame un ».
 *
 *   Authorization: Bearer sylas_cap_…   (jeton de portée « consommables »)
 *   { "id": "<identifiant de l'article, lu sur sa page>" }
 *
 * Le jeton ne permet QUE de retirer 1 à un consommable : rien lire d'autre, rien ajouter, rien supprimer. La réponse
 * porte une phrase à afficher, sans le nom de l'article (un écran verrouillé ne dit pas ce qu'il y a dans l'armoire).
 */
export const dynamic = "force-dynamic";

const pressSchema = z.object({ id: z.uuid() });

export async function POST(request: Request) {
  try {
    const token = /^Bearer\s+(\S+)$/i.exec(request.headers.get("authorization") ?? "")?.[1] ?? "";
    const owner = token ? await authenticateCaptureToken(getPool(), token, "consommables") : null;
    if (!owner) throw new AppError("UNAUTHENTICATED", "jeton absent, révoqué, ou sans la portée « Consommables »");
    if (!allowRequest(`capture-consommable:${owner.id}`, 20, 60_000)) throw new AppError("RATE_LIMITED", "trop d'appuis en une minute");
    const { id } = await readJson(request, pressSchema, 1024);
    const pool = getPool();
    // Un bouton envoie parfois deux fois le même appui : dans les 5 secondes, le second ne retire rien.
    if (!allowRequest(`capture-consommable-appui:${id}`, 1, 5_000)) {
      const now = await getConsumable(pool, id);
      if (!now) throw new AppError("NOT_FOUND", "consommable introuvable");
      return json({ ok: true, repeated: true, quantity: now.quantity, low: now.low, message: "Appui déjà noté." });
    }
    const before = await getConsumable(pool, id);
    if (!before) throw new AppError("NOT_FOUND", "consommable introuvable");
    const moved = await moveConsumable(pool, id, { delta: -1 }, "owner");
    const left = `Il en reste ${consumableCount(moved.quantity, before.unit)}.`;
    return json({
      ok: true,
      repeated: false,
      quantity: moved.quantity,
      low: moved.low,
      message: moved.low ? `Noté. ${left} À racheter.` : `Noté. ${left}`,
    });
  } catch (error) {
    return failure(error);
  }
}
