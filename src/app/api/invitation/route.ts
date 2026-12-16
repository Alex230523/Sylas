import { z } from "zod";
import { claimInvitation, completeInvitation, releaseInvitation } from "@/domains/members/members";
import { AppError } from "@/lib/errors";
import { assertSameOrigin, failure, readJson, requestMeta } from "@/server/http";
import { allowRequest } from "@/server/rate-limit";
import { getAuth, getPool } from "@/server/runtime";

/**
 * POST /api/invitation { token, name, email, password } — un proche crée son
 * compte avec le lien qu'Alex lui a transmis (lot 16).
 *
 * Seule porte d'entrée d'un proche : l'inscription publique de Better Auth
 * reste coupée. Le lien est réservé AVANT la création du compte (un clic
 * double ne crée pas deux comptes), et libéré si la création échoue. La base
 * fixe le rôle « proche » elle-même et refuse un sixième proche.
 * Réponse : celle de Better Auth, avec le cookie de session ; la page envoie
 * ensuite vers /proches/securite (passkey et second facteur obligatoires).
 */
export const dynamic = "force-dynamic";

const bodySchema = z.object({
  token: z.string().min(1).max(100),
  name: z.string().trim().min(1).max(80),
  email: z.email().max(200),
  password: z.string().min(12, "12 caractères minimum").max(256),
});

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const meta = requestMeta(request);
    // Un lien ne se devine pas (256 bits), mais on ne laisse pas essayer.
    if (!allowRequest(`invitation:${meta.ipAddress ?? "local"}`, 10, 10 * 60_000)) throw new AppError("RATE_LIMITED");
    const input = await readJson(request, bodySchema, 4 * 1024);
    const pool = getPool();
    const invitation = await claimInvitation(pool, input.token);
    let response: Response;
    try {
      response = await getAuth().api.signUpEmail({
        body: { name: input.name, email: input.email, password: input.password },
        headers: request.headers,
        asResponse: true,
      });
    } catch (error) {
      await releaseInvitation(pool, invitation.id);
      throw error;
    }
    if (!response.ok) {
      await releaseInvitation(pool, invitation.id);
      return response;
    }
    const created = (await response.clone().json()) as { user?: { id?: string } };
    if (!created.user?.id) throw new AppError("UNAVAILABLE", "compte créé sans identifiant");
    await completeInvitation(pool, invitation.id, created.user.id, meta);
    return response;
  } catch (error) {
    return failure(error);
  }
}
