import { createObject, objectInputSchema } from "@/domains/inventory/objects";
import { assertSameOrigin, failure, json, readJson } from "@/server/http";
import { getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/** POST /api/inventaire/objets — un objet de l'inventaire (pièce, valeur, garantie…). */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request);
    const input = await readJson(request, objectInputSchema);
    return json({ id: await createObject(getPool(), input, "owner") }, { status: 201 });
  } catch (error) {
    return failure(error);
  }
}
