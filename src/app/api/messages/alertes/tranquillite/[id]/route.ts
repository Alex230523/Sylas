import { ownerAction } from "@/server/actions";
import { failure, json, uuidParam } from "@/server/http";

/** DELETE /api/messages/alertes/tranquillite/:id — retirer une période de tranquillité. */
export const dynamic = "force-dynamic";

export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const id = uuidParam((await params).id);
    return json(await ownerAction(request, "messages.quiet.remove", () => ({ id })));
  } catch (error) {
    return failure(error);
  }
}
