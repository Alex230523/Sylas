import { panelInput, personPanel } from "@/domains/crm/person-panel";
import { assertSameOrigin, failure, json, readJson } from "@/server/http";
import { getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/**
 * POST /api/contacts/panneau { personId } — le panneau de la personne à côté d'une conversation (Messages).
 * En POST, comme la fiche compacte : l'identifiant ne passe ni dans une URL ni dans un journal d'accès.
 */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request);
    return json({ panel: await personPanel(getPool(), await readJson(request, panelInput)) });
  } catch (error) {
    return failure(error);
  }
}
