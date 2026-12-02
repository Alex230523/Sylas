import { messageInputSchema, sendMessage } from "@/domains/assistant/chat";
import { weatherBaseUrl } from "@/lib/env";
import { assertSameOrigin, failure, json, readJson } from "@/server/http";
import { allowRequest } from "@/server/rate-limit";
import { getKeyring, getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";
import { AppError } from "@/lib/errors";

/**
 * POST /api/assistant/conversations/:id/messages { text } — une question à
 * SYLAS. Réponse : texte, propositions créées (à valider), outils consultés.
 * 20 questions par minute au plus (le plafond mensuel de l'IA reste la vraie limite).
 */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export async function POST(request: Request, { params }: Context) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request);
    if (!allowRequest("assistant:web", 20, 60_000)) throw new AppError("RATE_LIMITED", "trop de questions en une minute");
    const { id } = await params;
    const input = await readJson(request, messageInputSchema, 16 * 1024);
    const turn = await sendMessage(getPool(), { keyring: getKeyring(), weather: { baseUrl: weatherBaseUrl() } }, id, input, {
      signal: request.signal,
    });
    return json(turn);
  } catch (error) {
    return failure(error);
  }
}
