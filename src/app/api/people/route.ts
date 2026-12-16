import { failure, json } from "@/server/http";
import { ownerAction } from "@/server/actions";

/**
 * POST /api/people — crée une personne : dans les contacts iCloud si un carnet
 * modifiable est branché (et `inICloud` n'est pas faux), sinon dans SYLAS seulement.
 * Action `crm.person.create`.
 */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    return json({ person: await ownerAction(request, "crm.person.create") }, { status: 201 });
  } catch (error) {
    return failure(error);
  }
}
