import { readFiche } from "@/domains/cockpit/fiches";
import { AppError } from "@/lib/errors";
import { parseFicheRef } from "@/lib/fiche";
import { failure, json } from "@/server/http";
import { getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/**
 * GET /api/aujourdhui/fiches/:ref — la fenêtre d'un élément du fil, relue à l'ouverture (plan unique 18) :
 * `evenement:<id>[@<début ISO>]`, `tache:<id>`, `mail:<id>`, `colis:<id>`. Lecture seule ; un module
 * coupé répond 403, un élément disparu 404. Réservé à Alex : un proche n'a pas de fil.
 */
export const dynamic = "force-dynamic";

export async function GET(request: Request, { params }: { params: Promise<{ ref: string }> }) {
  try {
    await requireOwnerApi(request);
    const ref = parseFicheRef(decodeURIComponent((await params).ref));
    if (!ref) throw new AppError("INVALID_INPUT", "fiche inconnue");
    return json({ fiche: await readFiche(getPool(), ref) });
  } catch (error) {
    return failure(error);
  }
}
