import { failure, json } from "@/server/http";
import { ownerAction } from "@/server/actions";

/**
 * POST /api/contacts/fusions { keepId, dropId, choices, deleteRemote } — fusionne deux fiches avec l'accord d'Alex.
 * `deleteRemote` est un second accord : sans lui, la fiche en double reste dans iCloud. Action `crm.person.merge`.
 */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const result = await ownerAction(request, "crm.person.merge");
    return json(result, { status: result.already ? 200 : 201 });
  } catch (error) {
    return failure(error);
  }
}
