import { failure, json } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** DELETE /api/interactions/:id — retire un échange noté à la main. Action `crm.interaction.delete`. */
export const dynamic = "force-dynamic";

export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    await ownerAction(request, "crm.interaction.delete", () => ({ id }));
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}
