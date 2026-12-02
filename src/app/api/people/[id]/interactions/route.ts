import { addInteractionNote, interactionNoteSchema } from "@/domains/crm/interactions";
import { assertSameOrigin, failure, json, readJson } from "@/server/http";
import { getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/** POST /api/people/:id/interactions { kind, occurredAt, note } — note un échange (appel, message, rencontre). */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export async function POST(request: Request, { params }: Context) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request);
    const { id } = await params;
    const input = await readJson(request, interactionNoteSchema);
    return json({ interaction: await addInteractionNote(getPool(), id, input, "owner") }, { status: 201 });
  } catch (error) {
    return failure(error);
  }
}
