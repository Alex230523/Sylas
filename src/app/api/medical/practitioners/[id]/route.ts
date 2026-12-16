import { failure, json, uuidParam } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** DELETE /api/medical/practitioners/:personId — ne plus compter cette personne parmi les soignants (connexion récente). Action `health.practitioner.remove`. */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export async function DELETE(request: Request, { params }: Context) {
  try {
    const id = uuidParam((await params).id);
    await ownerAction(request, "health.practitioner.remove", () => ({ personId: id }));
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}
