import { localDate } from "@/lib/time";
import { createPlace, placeInputSchema } from "@/domains/travel/places";
import { assertSameOrigin, failure, json, readJson } from "@/server/http";
import { getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/** POST /api/voyages/lieux — un lieu saisi à la main (avec coordonnées : un pin de la carte). */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request);
    const input = await readJson(request, placeInputSchema);
    return json({ id: await createPlace(getPool(), input, "owner", { today: localDate() }) }, { status: 201 });
  } catch (error) {
    return failure(error);
  }
}
