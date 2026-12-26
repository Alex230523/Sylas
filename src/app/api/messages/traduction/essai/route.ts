import { tryTranslator } from "@/domains/messages/translations";
import { failure, json } from "@/server/http";
import { requireTranslator } from "@/server/translation";

/** POST /api/messages/traduction/essai — une phrase inventée, pour savoir si le traducteur local marche (Réglages). */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    return json(await tryTranslator(await requireTranslator(request)));
  } catch (error) {
    return failure(error);
  }
}
