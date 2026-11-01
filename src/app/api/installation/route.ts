import { audit } from "@/lib/audit/audit";
import { assertSetupAllowed, ownerSetupSchema } from "@/lib/auth/owner";
import { setupToken } from "@/lib/env";
import { assertSameOrigin, failure, readJson, requestMeta } from "@/server/http";
import { getAuth, getPool } from "@/server/runtime";

/**
 * POST /api/installation — crée le compte du propriétaire, UNE fois.
 *
 * L'inscription publique de Better Auth est coupée (disabledPaths) : seule
 * cette route peut créer le compte, et seulement si le jeton
 * SYLAS_SETUP_TOKEN est fourni et qu'aucun compte n'existe. La base refuse de
 * toute façon un deuxième utilisateur (index user_single_owner).
 * Réponse : celle de Better Auth, avec le cookie de session.
 */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const input = await readJson(request, ownerSetupSchema, 4 * 1024);
    const pool = getPool();
    await assertSetupAllowed(pool, input.token, setupToken());
    const response = await getAuth().api.signUpEmail({
      body: { name: input.name, email: input.email, password: input.password },
      headers: request.headers,
      asResponse: true,
    });
    if (response.ok) {
      await audit(pool, { actor: "owner", action: "auth.owner_created", details: { name: input.name }, ...requestMeta(request) });
    }
    return response;
  } catch (error) {
    return failure(error);
  }
}
