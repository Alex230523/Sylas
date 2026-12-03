import { z } from "zod";
import { saveJournal } from "@/domains/travel/journal";
import { assertSameOrigin, failure, json, readJson } from "@/server/http";
import { getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/** PUT /api/voyages/:id/carnet { text } — le carnet d'Alex (vide : effacé ; un nouveau brouillon redevient possible). */
export const dynamic = "force-dynamic";

export async function PUT(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request);
    const { id } = await params;
    const { text } = await readJson(request, z.object({ text: z.string().max(20_000).nullable() }));
    await saveJournal(getPool(), id, text, "owner");
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}
