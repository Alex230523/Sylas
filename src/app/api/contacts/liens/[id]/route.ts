import { z } from "zod";
import { ownerAction } from "@/server/actions";
import { failure, json, uuidParam } from "@/server/http";

/**
 * PATCH /api/contacts/liens/:id { endedOn } — terminer un lien (il reste dans l'historique).
 * POST /api/contacts/liens/:id { decision } — valider ou écarter une suggestion.
 * DELETE /api/contacts/liens/:id — retirer un lien déclaré par erreur.
 */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };
const ended = z.strictObject({ endedOn: z.unknown() });
const decided = z.strictObject({ decision: z.unknown() });

export async function PATCH(request: Request, { params }: Context) {
  try {
    const id = uuidParam((await params).id);
    return json(await ownerAction(request, "crm.link.end", (body) => ({ id, ...ended.parse(body) })));
  } catch (error) {
    return failure(error);
  }
}

export async function POST(request: Request, { params }: Context) {
  try {
    const id = uuidParam((await params).id);
    return json(await ownerAction(request, "crm.link.decide", (body) => ({ id, ...decided.parse(body) })));
  } catch (error) {
    return failure(error);
  }
}

export async function DELETE(request: Request, { params }: Context) {
  try {
    const id = uuidParam((await params).id);
    return json(await ownerAction(request, "crm.link.remove", () => ({ id })));
  } catch (error) {
    return failure(error);
  }
}
