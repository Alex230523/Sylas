import { z } from "zod";
import { failure, json } from "@/server/http";
import { ownerAction } from "@/server/actions";

/**
 * POST /api/imports/amazon/:id?action=inventaire|ignorer — trier un article
 * commandé sur Amazon : l'ajouter à l'inventaire (`inventory.amazon.add`) ou
 * l'ignorer (`inventory.amazon.ignore`).
 */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export async function POST(request: Request, { params }: Context) {
  try {
    const lineId = (await params).id;
    const action = z.enum(["inventaire", "ignorer"]).parse(new URL(request.url).searchParams.get("action"));
    const result =
      action === "inventaire"
        ? await ownerAction(request, "inventory.amazon.add", () => ({ lineId }))
        : await ownerAction(request, "inventory.amazon.ignore", () => ({ lineIds: [lineId] }));
    return json(result);
  } catch (error) {
    return failure(error);
  }
}
