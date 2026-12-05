import { homeTerrainSchema, updateHomeTerrain } from "@/domains/homestead/plan";
import { assertSameOrigin, failure, json, readJson } from "@/server/http";
import { getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/** PUT /api/maison/plan — taille de « Chez moi » (le logement d'aujourd'hui, lot 12). */
export const dynamic = "force-dynamic";

export async function PUT(request: Request) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request);
    const input = await readJson(request, homeTerrainSchema, 1024);
    await updateHomeTerrain(getPool(), input, "owner");
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}
