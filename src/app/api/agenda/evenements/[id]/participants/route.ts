import { ownerAction } from "@/server/actions";
import { failure, json } from "@/server/http";

/**
 * POST /api/agenda/evenements/:id/participants — { occurrenceStart, personId | mentionId, invitation?, presence?, met? } :
 * consigner une personne à une occurrence, sans lui envoyer d'invitation (`agenda.participation.set`).
 */
export const dynamic = "force-dynamic";

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    return json(await ownerAction(request, "agenda.participation.set", (body) => ({ ...(body as object), eventId: id })));
  } catch (error) {
    return failure(error);
  }
}
