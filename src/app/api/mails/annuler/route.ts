import { failure, json } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** POST /api/mails/annuler — { group } : défait un geste tant qu'il n'est pas parti chez le fournisseur (`mail.undo`). */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    return json(await ownerAction(request, "mail.undo"));
  } catch (error) {
    return failure(error);
  }
}
