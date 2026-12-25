import { ownerAction } from "@/server/actions";
import { failure, json } from "@/server/http";

/** POST /api/contacts/reseau/question { personId, question, level: 1–5 | null } — action `crm.network.answer`. */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    return json(await ownerAction(request, "crm.network.answer"));
  } catch (error) {
    return failure(error);
  }
}
