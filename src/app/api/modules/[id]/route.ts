import { failure, json } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** PATCH /api/modules/:id { enabled } — active ou coupe un module. Action `modules.enable`. */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export async function PATCH(request: Request, { params }: Context) {
  try {
    const { id } = await params;
    await ownerAction(request, "modules.enable", (body) => ({ ...(body as object), id }));
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}
