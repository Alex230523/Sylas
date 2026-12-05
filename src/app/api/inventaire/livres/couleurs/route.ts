import { z } from "zod";
import { saveSpineColors, spineColorsSchema } from "@/domains/inventory/library";
import { assertSameOrigin, failure, json, readJson } from "@/server/http";
import { getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/**
 * POST /api/inventaire/livres/couleurs — couleurs des dos, calculées par le
 * navigateur depuis les couvertures (le serveur ne décode pas d'images).
 * N'écrit que les livres qui n'en ont pas encore.
 */
export const dynamic = "force-dynamic";

const schema = z.object({ colors: spineColorsSchema });

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request);
    const input = await readJson(request, schema, 64 * 1024);
    return json({ saved: await saveSpineColors(getPool(), input.colors) });
  } catch (error) {
    return failure(error);
  }
}
