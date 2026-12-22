import { failure, json } from "@/server/http";
import { ownerAction } from "@/server/actions";

/**
 * POST /api/contacts/rencontres — « Je l'ai croisé » : { personIds, occurredAt, approximate?, place?, eventId?,
 * occurrenceStart?, contextId?, reason?, note?, joinEncounterId? } (`crm.encounter.record`).
 */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    return json({ encounter: await ownerAction(request, "crm.encounter.record") }, { status: 201 });
  } catch (error) {
    return failure(error);
  }
}
