import { createTreatment, treatmentInputSchema } from "@/domains/health/treatments";
import { assertSameOrigin, failure, json, readJson } from "@/server/http";
import { getKeyring, getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/** POST /api/medical/treatments — nouveau complément ou médicament (zone santé : connexion récente). */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request, { recentAuth: true });
    const input = await readJson(request, treatmentInputSchema);
    const treatment = await createTreatment(getPool(), getKeyring(), input, "owner");
    return json({ id: treatment.id }, { status: 201 });
  } catch (error) {
    return failure(error);
  }
}
