import { createPerson, personInputSchema } from "@/domains/crm/people";
import { assertSameOrigin, failure, json, readJson } from "@/server/http";
import { getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/**
 * POST /api/people — crée une personne : dans les contacts iCloud si un carnet
 * modifiable est branché (et `inICloud` n'est pas faux), sinon dans SYLAS seulement.
 */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request);
    const input = await readJson(request, personInputSchema);
    return json({ person: await createPerson(getPool(), input, "owner") }, { status: 201 });
  } catch (error) {
    return failure(error);
  }
}
