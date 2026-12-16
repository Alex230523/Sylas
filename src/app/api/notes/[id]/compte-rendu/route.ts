import { failure, json, uuidParam } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** POST /api/notes/:id/compte-rendu — refaire le compte rendu d'un mémo dont la lecture a échoué. Action `notes.memo.retry`. */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export async function POST(request: Request, { params }: Context) {
  try {
    const id = uuidParam((await params).id);
    await ownerAction(request, "notes.memo.retry", () => ({ id }));
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}
