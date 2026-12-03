import { equipmentInputSchema, saveEquipment } from "@/domains/sport/equipment";
import { assertSameOrigin, failure, json, readJson } from "@/server/http";
import { getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/** POST /api/sport/materiel — un vélo ou une paire de chaussures, avec son compteur de départ. */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request);
    const input = await readJson(request, equipmentInputSchema);
    return json({ id: await saveEquipment(getPool(), null, input, "owner") }, { status: 201 });
  } catch (error) {
    return failure(error);
  }
}
