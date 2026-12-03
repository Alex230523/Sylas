import { checkHabit, habitCheckSchema } from "@/domains/journal/habits";
import { assertSameOrigin, failure, json, readJson } from "@/server/http";
import { getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/** PUT /api/journal/habitudes/:id/coche { day, done } — cocher ou décocher (aujourd'hui ou les 60 derniers jours). */
export const dynamic = "force-dynamic";

export async function PUT(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request);
    const { id } = await params;
    await checkHabit(getPool(), id, await readJson(request, habitCheckSchema), "owner");
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}
