import { z } from "zod";
import { ownerAction } from "@/server/actions";
import { failure, json, uuidParam } from "@/server/http";

/** POST …/:id { decision } — confirmer une compétence ou trancher une suggestion ; DELETE …/:id — la retirer. */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };
const decided = z.strictObject({ decision: z.unknown() });

export async function POST(request: Request, { params }: Context) {
  try {
    const id = uuidParam((await params).id);
    return json(await ownerAction(request, "crm.skill.decide", (body) => ({ id, ...decided.parse(body) })));
  } catch (error) {
    return failure(error);
  }
}

export async function DELETE(request: Request, { params }: Context) {
  try {
    const id = uuidParam((await params).id);
    return json(await ownerAction(request, "crm.skill.remove", () => ({ id })));
  } catch (error) {
    return failure(error);
  }
}
