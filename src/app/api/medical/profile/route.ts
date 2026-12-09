import { profileSchema, saveHealthProfile } from "@/domains/health/dossier";
import { assertSameOrigin, failure, json, readJson } from "@/server/http";
import { getKeyring, getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/** PUT /api/medical/profile — fiche de base de la santé (connexion récente). */
export const dynamic = "force-dynamic";

export async function PUT(request: Request) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request, { recentAuth: true });
    const input = await readJson(request, profileSchema);
    await saveHealthProfile(getPool(), getKeyring(), input, "owner");
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}
