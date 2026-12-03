import { addStop, stopInputSchema } from "@/domains/travel/trips";
import { assertSameOrigin, failure, json, readJson } from "@/server/http";
import { getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/** POST /api/voyages/:id/etapes — ajoute une étape (lieu connu ou nouveau lieu) à la fin de l'itinéraire. */
export const dynamic = "force-dynamic";

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request);
    const { id } = await params;
    const input = await readJson(request, stopInputSchema);
    return json({ id: await addStop(getPool(), id, input, "owner") }, { status: 201 });
  } catch (error) {
    return failure(error);
  }
}
