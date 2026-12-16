import { failure, json, uuidParam } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** PUT /api/sport/materiel/:id — modifie le matériel (`sport.equipment.save`) ; DELETE — le met à la retraite (`sport.equipment.retire`). */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export async function PUT(request: Request, { params }: Context) {
  try {
    const id = uuidParam((await params).id);
    await ownerAction(request, "sport.equipment.save", (equipment) => ({ id, equipment }));
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}

export async function DELETE(request: Request, { params }: Context) {
  try {
    const id = uuidParam((await params).id);
    await ownerAction(request, "sport.equipment.retire", () => ({ id }));
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}
