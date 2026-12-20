import { failure, json, uuidParam } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** POST /api/contacts/fusions/:id/annuler — défait une fusion. Action `crm.merge.undo`. */
export const dynamic = "force-dynamic";

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const id = uuidParam((await params).id);
    await ownerAction(request, "crm.merge.undo", () => ({ id }));
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}
