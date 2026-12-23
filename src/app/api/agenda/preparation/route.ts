import { ownerAction } from "@/server/actions";
import { failure, json } from "@/server/http";

/** POST { eventId, occurrenceStart, objective } — l'objectif privé d'une occurrence (`calendar.meeting.objective`). */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    return json(await ownerAction(request, "calendar.meeting.objective"));
  } catch (error) {
    return failure(error);
  }
}
