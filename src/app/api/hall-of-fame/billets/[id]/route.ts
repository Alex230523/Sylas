import { removeTicket, ticketPatchSchema, updateTicket } from "@/domains/halloffame/tickets";
import { assertSameOrigin, failure, json, readJson } from "@/server/http";
import { getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/** PATCH /api/hall-of-fame/billets/:id — corrige un billet ; DELETE — le retire (l'événement de l'agenda reste). */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export async function PATCH(request: Request, { params }: Context) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request);
    const { id } = await params;
    const input = await readJson(request, ticketPatchSchema);
    await updateTicket(getPool(), id, input, "owner");
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}

export async function DELETE(request: Request, { params }: Context) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request);
    const { id } = await params;
    await removeTicket(getPool(), id, "owner");
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}
