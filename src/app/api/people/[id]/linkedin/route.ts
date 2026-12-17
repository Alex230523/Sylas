import { failure, json, uuidParam } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** PUT /api/people/:id/linkedin { url } — pose ou retire (url: null) le lien LinkedIn (`crm.person.set_linkedin`). */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export async function PUT(request: Request, { params }: Context) {
  try {
    const id = uuidParam((await params).id);
    return json(await ownerAction(request, "crm.person.set_linkedin", (body) => ({ id, url: (body as { url?: unknown })?.url ?? null })));
  } catch (error) {
    return failure(error);
  }
}
