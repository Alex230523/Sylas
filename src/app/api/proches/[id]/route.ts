import { ownerAction } from "@/server/actions";
import { failure, json } from "@/server/http";

/** DELETE /api/proches/:id — retire l'accès d'un proche (son compte est supprimé). Action `members.remove`. */
export const dynamic = "force-dynamic";

export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    await ownerAction(request, "members.remove", () => ({ userId: id }));
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}
