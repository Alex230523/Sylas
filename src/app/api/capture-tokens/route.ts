import { captureTokenInputSchema, createCaptureToken } from "@/domains/tasks/capture";
import { assertSameOrigin, failure, json, readJson, requestMeta } from "@/server/http";
import { getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/**
 * POST /api/capture-tokens { label, scope? } — crée un jeton pour un Raccourci iOS
 * (portée « capture » par défaut, ou « assistant » pour « Dis Siri, SYLAS »).
 * Le jeton n'est renvoyé qu'ici, une seule fois. Connexion récente exigée.
 */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request, { recentAuth: true });
    const input = await readJson(request, captureTokenInputSchema);
    const { token, record } = await createCaptureToken(getPool(), input, "owner", requestMeta(request));
    return json({ token, record }, { status: 201 });
  } catch (error) {
    return failure(error);
  }
}
