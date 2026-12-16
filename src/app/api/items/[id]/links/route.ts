import { listLinks } from "@/lib/items/links";
import { ownerAction } from "@/server/actions";
import { failure, json, uuidParam } from "@/server/http";
import { getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/**
 * GET  /api/items/:id/links — liens d'un élément (dans les deux sens)
 * POST /api/items/:id/links — relie cet élément à un autre { toItemId, relation, note? } — action `items.link`
 */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export async function GET(request: Request, { params }: Context) {
  try {
    await requireOwnerApi(request);
    const { id } = await params;
    return json({ links: await listLinks(getPool(), id) });
  } catch (error) {
    return failure(error);
  }
}

export async function POST(request: Request, { params }: Context) {
  try {
    const fromItemId = uuidParam((await params).id);
    const result = await ownerAction(request, "items.link", (body) => ({ ...(body as object), fromItemId }));
    return json(result, { status: result.created ? 201 : 200 });
  } catch (error) {
    return failure(error);
  }
}
