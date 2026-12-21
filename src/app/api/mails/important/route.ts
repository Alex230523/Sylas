import { failure, json } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** POST /api/mails/important — { mailIds, starred } : l'étoile « Important », répercutée chez le fournisseur (`mail.star.set`). */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    return json(await ownerAction(request, "mail.star.set"));
  } catch (error) {
    return failure(error);
  }
}
