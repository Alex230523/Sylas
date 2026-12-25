import { ownerAction } from "@/server/actions";
import { failure, json, uuidParam } from "@/server/http";

/** POST …/:id/afficher — l'IBAN en clair, à la demande ; connexion récente et audit, action `crm.private.reveal`. */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export async function POST(request: Request, { params }: Context) {
  try {
    const id = uuidParam((await params).id);
    return json(await ownerAction(request, "crm.private.reveal", () => ({ id })));
  } catch (error) {
    return failure(error);
  }
}
