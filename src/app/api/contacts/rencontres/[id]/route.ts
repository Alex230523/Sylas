import { failure, json, uuidParam } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** POST /api/contacts/rencontres/:id — corriger le compte rendu commun d'une rencontre (`crm.encounter.update`). */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export async function POST(request: Request, { params }: Context) {
  try {
    const id = uuidParam((await params).id);
    return json({ encounter: await ownerAction(request, "crm.encounter.update", (body) => ({ ...(body as object), id })) });
  } catch (error) {
    return failure(error);
  }
}
