import { memberAction } from "@/server/actions";
import { failure, json, uuidParam } from "@/server/http";

/**
 * POST /api/espaces/livres/:id/emprunt — un proche demande ce livre
 * (`library.borrow.request`) ; DELETE — il retire sa demande
 * (`library.borrow.cancel`). Espace « Livres » en écriture (lot 16).
 */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export async function POST(request: Request, { params }: Context) {
  try {
    const bookId = uuidParam((await params).id);
    return json(await memberAction(request, "library.borrow.request", () => ({ bookId })), { status: 201 });
  } catch (error) {
    return failure(error);
  }
}

export async function DELETE(request: Request, { params }: Context) {
  try {
    const bookId = uuidParam((await params).id);
    await memberAction(request, "library.borrow.cancel", () => ({ bookId }));
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}
