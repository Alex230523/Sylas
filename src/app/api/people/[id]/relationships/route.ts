import { failure, json, uuidParam } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** POST /api/people/:id/relationships { otherId, kind, label? } — relie deux personnes. Action `crm.relationship.add`. */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export async function POST(request: Request, { params }: Context) {
  try {
    const id = uuidParam((await params).id);
    const relationship = await ownerAction(request, "crm.relationship.add", (body) => ({ ...(body as object), personId: id }));
    return json({ relationship }, { status: 201 });
  } catch (error) {
    return failure(error);
  }
}
