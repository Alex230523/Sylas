import { z } from "zod";
import { importInputSchema, previewPinTravelerImport } from "@/domains/travel/pin-traveler-import";
import { assertSameOrigin, failure, json, readJson } from "@/server/http";
import { getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/**
 * POST /api/voyages/imports/apercu — ce qu'un import ferait, sans rien écrire :
 * lignes nouvelles, rapprochées, mises à jour, en attente, rejetées, avec pour
 * chaque anomalie son fichier, sa ligne, sa cause et une correction possible.
 * Lecture seule : pas d'action, mais la même porte (origine, session d'Alex).
 */
export const dynamic = "force-dynamic";

const MAX_BYTES = 25 * 1024 * 1024;

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request);
    const body = await readJson(request, z.unknown(), MAX_BYTES);
    return json(await previewPinTravelerImport(getPool(), importInputSchema.parse(body)));
  } catch (error) {
    return failure(error);
  }
}
