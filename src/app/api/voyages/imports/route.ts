import { failure, json } from "@/server/http";
import { ownerAction } from "@/server/actions";

/**
 * POST /api/voyages/imports — écrit un lot d'import Pin Traveler (`travel.import.apply`).
 * Le corps porte le texte des fichiers choisis et les décisions prises dans
 * l'aperçu ; les fichiers eux-mêmes ne sont pas gardés.
 */
export const dynamic = "force-dynamic";

const MAX_BYTES = 25 * 1024 * 1024;

export async function POST(request: Request) {
  try {
    return json(await ownerAction(request, "travel.import.apply", (body) => body, { maxBytes: MAX_BYTES }));
  } catch (error) {
    return failure(error);
  }
}
