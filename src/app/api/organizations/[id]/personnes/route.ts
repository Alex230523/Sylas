import { failure, json, uuidParam } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** POST /api/organizations/:id/personnes { personId, role } — donner un rôle à une personne. Action `crm.affiliation.role.set`. */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export async function POST(request: Request, { params }: Context) {
  try {
    const organizationId = uuidParam((await params).id);
    return json(await ownerAction(request, "crm.affiliation.role.set", (body) => ({ ...(body as object), organizationId })));
  } catch (error) {
    return failure(error);
  }
}
