import { failure, json, uuidParam } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** DELETE /api/medical/genome/markers/:id — ne plus suivre un marqueur (connexion récente). Action `health.genome_marker.delete`. */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export async function DELETE(request: Request, { params }: Context) {
  try {
    const id = uuidParam((await params).id);
    await ownerAction(request, "health.genome_marker.delete", () => ({ id }));
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}
