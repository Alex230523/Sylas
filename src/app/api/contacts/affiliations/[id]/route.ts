import { z } from "zod";
import { ownerAction } from "@/server/actions";
import { failure, json, uuidParam } from "@/server/http";

/** PATCH /api/contacts/affiliations/:id { endedOn } — terminer un poste (il reste dans le parcours) — `crm.affiliation.end`. */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };
const ended = z.strictObject({ endedOn: z.unknown() });

export async function PATCH(request: Request, { params }: Context) {
  try {
    const id = uuidParam((await params).id);
    return json(await ownerAction(request, "crm.affiliation.end", (body) => ({ id, ...ended.parse(body) })));
  } catch (error) {
    return failure(error);
  }
}
