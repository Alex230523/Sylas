import { failure, json, uuidParam } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** POST /api/contacts/rencontres/:id/retirer — { personId } : retirer une personne d'une rencontre (`crm.encounter.remove`). */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export async function POST(request: Request, { params }: Context) {
  try {
    const id = uuidParam((await params).id);
    return json(await ownerAction(request, "crm.encounter.remove", (body) => ({ ...(body as object), id })));
  } catch (error) {
    return failure(error);
  }
}
