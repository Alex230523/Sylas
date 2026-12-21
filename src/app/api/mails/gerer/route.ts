import { failure, json } from "@/server/http";
import { ownerAction } from "@/server/actions";

/**
 * POST /api/mails/gerer — { mailIds, action } : archiver, corbeille, restaurer, lu, non lu, Important
 * (`mail.manage`). Fait dans SYLAS tout de suite, chez le fournisseur après 20 secondes d'annulation possible.
 */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    return json(await ownerAction(request, "mail.manage"));
  } catch (error) {
    return failure(error);
  }
}
