import { ownerAction } from "@/server/actions";
import { failure, json, uuidParam } from "@/server/http";

/** DELETE — retirer une contribution (`crm.gift.contribution.remove`). */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export async function DELETE(request: Request, { params }: Context) {
  try {
    const id = uuidParam((await params).id);
    return json(await ownerAction(request, "crm.gift.contribution.remove", () => ({ id })));
  } catch (error) {
    return failure(error);
  }
}
