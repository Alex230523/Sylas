import { failure, json } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** PUT /api/voyages/imports/surveillance — suspend ou reprend le dossier surveillé (`travel.watch.pause`). */
export const dynamic = "force-dynamic";

export async function PUT(request: Request) {
  try {
    await ownerAction(request, "travel.watch.pause");
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}
