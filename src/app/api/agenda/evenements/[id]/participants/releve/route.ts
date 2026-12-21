import { ownerAction } from "@/server/actions";
import { failure, json } from "@/server/http";

/**
 * POST /api/agenda/evenements/:id/participants/releve — { occurrenceStart, personIds, presence, met? } : le relevé en
 * lot après l'événement, les exceptions restant décochées (`agenda.participation.confirm`).
 */
export const dynamic = "force-dynamic";

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    return json(await ownerAction(request, "agenda.participation.confirm", (body) => ({ ...(body as object), eventId: id })));
  } catch (error) {
    return failure(error);
  }
}
