import { failure, json } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** POST /api/mails/resultats { query, action, expected } — un geste sur tous les résultats d'une vue (`mail.manage_results`). */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    return json(await ownerAction(request, "mail.manage_results"));
  } catch (error) {
    return failure(error);
  }
}
