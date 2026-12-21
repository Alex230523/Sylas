import { z } from "zod";
import { failure, json, uuidParam } from "@/server/http";
import { ownerAction } from "@/server/actions";

/**
 * POST /api/mails/:id/categories — { categoryIds } : les catégories choisies à la main pour ce mail
 * (`mail.categories.set`). Ce sont des vues : rien ne bouge chez le fournisseur.
 */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };
const body = z.strictObject({ categoryIds: z.array(z.string()).max(22) });

export async function POST(request: Request, { params }: Context) {
  try {
    const mailId = uuidParam((await params).id);
    return json(await ownerAction(request, "mail.categories.set", (raw) => ({ mailId, ...body.parse(raw) })));
  } catch (error) {
    return failure(error);
  }
}
