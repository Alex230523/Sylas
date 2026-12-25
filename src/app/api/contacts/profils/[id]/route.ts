import { ownerAction } from "@/server/actions";
import { failure, json, uuidParam } from "@/server/http";

/** DELETE /api/contacts/profils/:id — action `crm.identity.remove`. */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export async function DELETE(request: Request, { params }: Context) {
  try {
    const id = uuidParam((await params).id);
    return json(await ownerAction(request, "crm.identity.remove", () => ({ id })));
  } catch (error) {
    return failure(error);
  }
}
