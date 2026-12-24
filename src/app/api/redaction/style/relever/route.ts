import { ownerAction } from "@/server/actions";
import { failure, json } from "@/server/http";

/** POST /api/redaction/style/relever { contextId, relation, consent } — relever un profil dans les mails envoyés, sur place. */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    return json(await ownerAction(request, "writing.style.learn"));
  } catch (error) {
    return failure(error);
  }
}
