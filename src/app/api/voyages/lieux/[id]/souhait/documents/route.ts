import { failure, json, uuidParam } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** POST /api/voyages/lieux/:id/souhait/documents — relie un document à ce souhait (`travel.wish.document.add`). */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export async function POST(request: Request, { params }: Context) {
  try {
    const id = uuidParam((await params).id);
    await ownerAction(request, "travel.wish.document.add", (document) => ({ id, document }));
    return json({ ok: true }, { status: 201 });
  } catch (error) {
    return failure(error);
  }
}
