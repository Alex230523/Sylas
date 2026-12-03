import { connectImmich, disconnectImmich, immichConnectSchema } from "@/connectors/photos-accounts";
import { assertSameOrigin, failure, json, readJson, requestMeta } from "@/server/http";
import { getKeyring, getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/**
 * POST /api/voyages/immich { baseUrl, publicUrl?, apiKey } — branche Immich après
 * avoir essayé la clé (connexion récente : c'est un secret) ; DELETE — le débranche.
 */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request, { recentAuth: true });
    const input = await readJson(request, immichConnectSchema);
    return json(await connectImmich(getPool(), getKeyring(), input, "owner", requestMeta(request)), { status: 201 });
  } catch (error) {
    return failure(error);
  }
}

export async function DELETE(request: Request) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request);
    await disconnectImmich(getPool(), "owner", requestMeta(request));
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}
