import { z } from "zod";
import { setFavorite } from "@/domains/home/entities";
import { assertSameOrigin, failure, json, readJson } from "@/server/http";
import { getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/** POST /api/maison/favori { entityId, favorite } — épingle un appareil en tête de la page Maison. */
export const dynamic = "force-dynamic";

const schema = z.object({ entityId: z.string().max(255), favorite: z.boolean() });

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request);
    const input = await readJson(request, schema);
    await setFavorite(getPool(), input.entityId, input.favorite, "owner");
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}
