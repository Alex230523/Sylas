import { ownerAction } from "@/server/actions";
import { failure, json, uuidParam } from "@/server/http";

/** DELETE /api/proches/invitations/:id — annule une invitation pas encore utilisée. Action `members.invitation.revoke`. */
export const dynamic = "force-dynamic";

export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const id = uuidParam((await params).id);
    await ownerAction(request, "members.invitation.revoke", () => ({ id }));
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}
