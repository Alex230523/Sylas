import { z } from "zod";
import { ownerAction } from "@/server/actions";
import { failure, json, uuidParam } from "@/server/http";

/** POST { status, givenOn? } — idée, acheté ou offert (`crm.gift.status`) ; DELETE — retirer le cadeau (`crm.gift.remove`). */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };
const statusBody = z.strictObject({ status: z.unknown(), givenOn: z.unknown().optional() });

export async function POST(request: Request, { params }: Context) {
  try {
    const id = uuidParam((await params).id);
    return json(await ownerAction(request, "crm.gift.status", (body) => ({ id, ...statusBody.parse(body) })));
  } catch (error) {
    return failure(error);
  }
}

export async function DELETE(request: Request, { params }: Context) {
  try {
    const id = uuidParam((await params).id);
    return json(await ownerAction(request, "crm.gift.remove", () => ({ id })));
  } catch (error) {
    return failure(error);
  }
}
