import { failure, json } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** POST /api/calendar/flow — crée une période de flow (`calendar.flow.create`). */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    return json({ block: await ownerAction(request, "calendar.flow.create") }, { status: 201 });
  } catch (error) {
    return failure(error);
  }
}
