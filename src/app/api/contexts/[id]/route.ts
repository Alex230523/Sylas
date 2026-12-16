import { failure, json } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** PATCH /api/contexts/:id — modifie le contexte. Action `contexts.update`. */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export async function PATCH(request: Request, { params }: Context) {
  try {
    const { id } = await params;
    return json({ context: await ownerAction(request, "contexts.update", (patch) => ({ id, patch })) });
  } catch (error) {
    return failure(error);
  }
}
