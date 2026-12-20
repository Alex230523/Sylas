import { failure, json, uuidParam } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** PUT /api/sport/materiel/:id/inventaire — relie le matériel à un objet de l'inventaire (`{ inventoryItemId }`, null pour le détacher). Action `sport.equipment.link`. */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export async function PUT(request: Request, { params }: Context) {
  try {
    const id = uuidParam((await params).id);
    await ownerAction(request, "sport.equipment.link", (body) => ({ ...(body as object), id }));
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}
