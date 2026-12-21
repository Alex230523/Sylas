import { failure, json } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** POST /api/contacts/listes — crée une liste de contacts, manuelle ou dynamique (`crm.list.create`). */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    return json(await ownerAction(request, "crm.list.create"), { status: 201 });
  } catch (error) {
    return failure(error);
  }
}
