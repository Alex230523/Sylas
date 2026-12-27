import { failure, json, uuidParam } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** POST /api/finances/biens/:id/charges — ajoute une charge récurrente au bien. Action `finances.property_charge.create`. */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export async function POST(request: Request, { params }: Context) {
  try {
    const propertyId = uuidParam((await params).id);
    return json(await ownerAction(request, "finances.property_charge.create", (body) => ({ ...(body as object), propertyId })), {
      status: 201,
    });
  } catch (error) {
    return failure(error);
  }
}
