import { AppError } from "@/lib/errors";
import { weatherBaseUrl } from "@/lib/env";
import { askFromSiri, messageInputSchema } from "@/domains/assistant/chat";
import { authenticateCaptureToken } from "@/domains/tasks/capture";
import { failure, json, readJson } from "@/server/http";
import { allowRequest } from "@/server/rate-limit";
import { getKeyring, getPool } from "@/server/runtime";

/**
 * POST /api/assistant/siri — « Dis Siri, SYLAS » (Raccourci iOS, ADR 0019).
 *
 *   Authorization: Bearer sylas_cap_…   (jeton de portée « assistant », Réglages › Raccourcis)
 *   { "text": "Qu'est-ce que j'ai demain ?" }
 *
 * Réponse : { reply } à lire à voix haute. Le jeton ne permet que de poser
 * des questions et de créer des PROPOSITIONS, validées ensuite dans SYLAS.
 * 10 questions par minute au plus. En cas d'échec, la réponse porte aussi un
 * `reply` : Siri dit ce qui ne va pas plutôt que de rester muet.
 */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const header = request.headers.get("authorization") ?? "";
    const token = /^Bearer\s+(\S+)$/i.exec(header)?.[1] ?? "";
    const owner = token ? await authenticateCaptureToken(getPool(), token, "assistant") : null;
    if (!owner) throw new AppError("UNAUTHENTICATED", "jeton absent, révoqué, inconnu ou sans la portée « assistant »");
    if (!allowRequest(`siri:${owner.id}`, 10, 60_000)) throw new AppError("RATE_LIMITED", "trop de questions en une minute");
    const input = await readJson(request, messageInputSchema, 8 * 1024);
    const turn = await askFromSiri(getPool(), { keyring: getKeyring(), weather: { baseUrl: weatherBaseUrl() } }, input);
    return json({ ok: true, reply: turn.reply, proposals: turn.proposals.length });
  } catch (error) {
    if (error instanceof AppError) {
      return json({ ok: false, error: error.code, reply: siriSentence(error) }, { status: error.status });
    }
    return failure(error);
  }
}

/** La phrase que Siri lit quand la question n'a pas pu aboutir. */
function siriSentence(error: AppError): string {
  switch (error.code) {
    case "UNAUTHENTICATED":
      return "Ce Raccourci n'a plus de jeton valable : crée un jeton « Assistant » dans les réglages de SYLAS.";
    case "RATE_LIMITED":
      return "Trop de questions d'un coup. Réessaie dans une minute.";
    case "INVALID_INPUT":
    case "TOO_LARGE":
      return "Je n'ai pas compris la question.";
    case "UNAVAILABLE":
      return error.message !== error.code
        ? `Je ne peux pas répondre pour l'instant : ${error.message.replace(/[.\s]+$/, "")}.`
        : "Je ne peux pas répondre pour l'instant.";
    default:
      return "Je ne peux pas répondre pour l'instant.";
  }
}
