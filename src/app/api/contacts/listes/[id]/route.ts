import { failure, json, uuidParam } from "@/server/http";
import { ownerAction } from "@/server/actions";

/**
 * PATCH  /api/contacts/listes/:id — renomme, ou change la règle d'une liste dynamique (`crm.list.update`)
 * DELETE /api/contacts/listes/:id — supprime la liste, jamais ses contacts (`crm.list.delete`)
 */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export async function PATCH(request: Request, { params }: Context) {
  try {
    const id = uuidParam((await params).id);
    return json(await ownerAction(request, "crm.list.update", (body) => ({ ...(body as object), id })));
  } catch (error) {
    return failure(error);
  }
}

export async function DELETE(request: Request, { params }: Context) {
  try {
    const id = uuidParam((await params).id);
    return json(await ownerAction(request, "crm.list.delete", () => ({ id })));
  } catch (error) {
    return failure(error);
  }
}
