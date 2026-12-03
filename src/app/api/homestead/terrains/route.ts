import { createListing, listingInputSchema } from "@/domains/homestead/land";
import { assertSameOrigin, failure, json, readJson } from "@/server/http";
import { getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/** POST /api/homestead/terrains — une annonce de terrain saisie à la main (sans doublon par adresse web). */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request);
    const input = await readJson(request, listingInputSchema);
    const result = await createListing(getPool(), input, "owner");
    return json(result, { status: result.created ? 201 : 200 });
  } catch (error) {
    return failure(error);
  }
}
