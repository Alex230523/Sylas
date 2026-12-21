import { cardInput, personCard } from "@/domains/crm/person-card";
import { assertSameOrigin, failure, json, readJson } from "@/server/http";
import { getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/**
 * POST /api/contacts/carte — { personId } ou { email } / { phone } / { platform, value } : la fiche compacte
 * (M8). En POST pour que l'adresse ou le numéro ne passent jamais dans une URL ni un journal d'accès.
 */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request);
    return json(await personCard(getPool(), await readJson(request, cardInput)));
  } catch (error) {
    return failure(error);
  }
}
