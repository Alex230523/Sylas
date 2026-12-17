import { failure, json } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** PUT /api/voyages/trains/gare { stationId, name } — gare de départ habituelle (`travel.home_station.set`). */
export const dynamic = "force-dynamic";

export async function PUT(request: Request) {
  try {
    return json(await ownerAction(request, "travel.home_station.set"));
  } catch (error) {
    return failure(error);
  }
}
