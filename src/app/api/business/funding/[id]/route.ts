import { failure, json, uuidParam } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** PATCH /api/business/funding/:id — modifie un sponsor ou un subside (`business.funding.update`). DELETE — le sort de la liste, la ligne reste archivée (`business.funding.archive`). */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export async function PATCH(request: Request, { params }: Context) {
  try {
    const id = uuidParam((await params).id);
    await ownerAction(request, "business.funding.update", (patch) => ({ id, patch }));
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}

export async function DELETE(request: Request, { params }: Context) {
  try {
    const id = uuidParam((await params).id);
    await ownerAction(request, "business.funding.archive", () => ({ id }));
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}
