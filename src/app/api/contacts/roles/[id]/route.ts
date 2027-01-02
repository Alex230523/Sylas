import { failure, json, uuidParam } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** DELETE /api/contacts/roles/:id — retire un rôle : effacé s'il vient d'être posé, terminé sinon (`crm.role.withdraw`). */
export const dynamic = "force-dynamic";

export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const id = uuidParam((await params).id);
    return json(await ownerAction(request, "crm.role.withdraw", () => ({ id })));
  } catch (error) {
    return failure(error);
  }
}
