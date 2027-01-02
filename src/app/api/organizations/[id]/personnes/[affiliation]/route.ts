import { failure, json, uuidParam } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** DELETE /api/organizations/:id/personnes/:affiliation — retirer le rôle d'une personne. Action `crm.affiliation.role.clear`. */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string; affiliation: string }> };

export async function DELETE(request: Request, { params }: Context) {
  try {
    const { id, affiliation } = await params;
    const input = { id: uuidParam(affiliation), organizationId: uuidParam(id) };
    return json(await ownerAction(request, "crm.affiliation.role.clear", () => input));
  } catch (error) {
    return failure(error);
  }
}
