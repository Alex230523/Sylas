import { addGenomeMarker, markerSchema } from "@/domains/health/dossier";
import { assertSameOrigin, failure, json, readJson } from "@/server/http";
import { getKeyring, getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/** POST /api/medical/genome/markers — suivre un marqueur (rsid, libellé, note) (connexion récente). */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request, { recentAuth: true });
    const input = await readJson(request, markerSchema);
    return json({ id: await addGenomeMarker(getPool(), getKeyring(), input, "owner") }, { status: 201 });
  } catch (error) {
    return failure(error);
  }
}
