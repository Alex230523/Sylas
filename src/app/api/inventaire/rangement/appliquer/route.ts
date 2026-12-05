import { applyShelving, shelvingSchema } from "@/domains/inventory/library";
import { assertSameOrigin, failure, json, readJson } from "@/server/http";
import { getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/** POST /api/inventaire/rangement/appliquer — applique la proposition de rangement (recalculée au moment d'appliquer). */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request);
    const input = await readJson(request, shelvingSchema, 1024);
    return json(await applyShelving(getPool(), input, "owner"));
  } catch (error) {
    return failure(error);
  }
}
