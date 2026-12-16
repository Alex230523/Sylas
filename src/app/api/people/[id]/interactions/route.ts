import { failure, json, uuidParam } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** POST /api/people/:id/interactions { kind, occurredAt, note } — note un échange (appel, message, rencontre). Action `crm.interaction.add`. */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export async function POST(request: Request, { params }: Context) {
  try {
    const id = uuidParam((await params).id);
    const interaction = await ownerAction(request, "crm.interaction.add", (body) => ({ ...(body as object), personId: id }));
    return json({ interaction }, { status: 201 });
  } catch (error) {
    return failure(error);
  }
}
