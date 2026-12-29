import { answerMapQuestion } from "@/domains/crm/map-question";
import { localDate } from "@/lib/time";
import { failure, json } from "@/server/http";
import { getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/**
 * GET /api/contacts/reseau/demande?q=…[&cible=<id>] — « Demander à la carte » : ce que la question veut dire et les
 * personnes à allumer. Lecture seule, sans IA ; `cible` tranche quand plusieurs noms correspondent.
 */
export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

export async function GET(request: Request) {
  try {
    await requireOwnerApi(request);
    const params = new URL(request.url).searchParams;
    const target = params.get("cible");
    return json({
      answer: await answerMapQuestion(
        getPool(),
        (params.get("q") ?? "").slice(0, 200),
        localDate(),
        target && UUID.test(target) ? target : null,
      ),
    });
  } catch (error) {
    return failure(error);
  }
}
