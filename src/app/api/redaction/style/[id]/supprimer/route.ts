import { ownerAction } from "@/server/actions";
import { failure, json, uuidParam } from "@/server/http";

/** POST /api/redaction/style/:id/supprimer — effacer un profil de style (`writing.style.delete`). */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export async function POST(request: Request, { params }: Context) {
  try {
    const id = uuidParam((await params).id);
    return json(await ownerAction(request, "writing.style.delete", () => ({ id })));
  } catch (error) {
    return failure(error);
  }
}
