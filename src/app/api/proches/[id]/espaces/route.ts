import { ownerAction } from "@/server/actions";
import { failure, json } from "@/server/http";

/** PUT /api/proches/:id/espaces { spaces: [{ space, level }] } — les espaces ouverts à un proche. Action `members.spaces.set`. */
export const dynamic = "force-dynamic";

export async function PUT(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    await ownerAction(request, "members.spaces.set", (body) => ({ userId: id, spaces: (body as { spaces?: unknown })?.spaces }));
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}
