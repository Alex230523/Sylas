import { practitionerInputSchema, savePractitioner } from "@/domains/health/records";
import { assertSameOrigin, failure, json, readJson } from "@/server/http";
import { getKeyring, getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/** POST /api/medical/practitioners { personId, specialty? } — une personne du CRM devient soignant (connexion récente). */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request, { recentAuth: true });
    const input = await readJson(request, practitionerInputSchema);
    await savePractitioner(getPool(), getKeyring(), input, "owner");
    return json({ ok: true }, { status: 201 });
  } catch (error) {
    return failure(error);
  }
}
