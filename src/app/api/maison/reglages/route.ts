import { homeSettingsSchema, updateHomeSettings } from "@/domains/home/entities";
import { assertSameOrigin, failure, json, readJson } from "@/server/http";
import { getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/** PATCH /api/maison/reglages — scènes des règles, boîtes et texte de la réponse automatique. */
export const dynamic = "force-dynamic";

export async function PATCH(request: Request) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request);
    const input = await readJson(request, homeSettingsSchema);
    return json(await updateHomeSettings(getPool(), input, "owner"));
  } catch (error) {
    return failure(error);
  }
}
