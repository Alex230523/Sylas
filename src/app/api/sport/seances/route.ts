import { createManualWorkout, manualWorkoutSchema } from "@/domains/sport/workouts";
import { assertSameOrigin, failure, json, readJson } from "@/server/http";
import { getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/** POST /api/sport/seances — séance saisie à la main (jour, heure, durée, distance, séance de la rotation). */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request);
    const input = await readJson(request, manualWorkoutSchema);
    return json({ id: await createManualWorkout(getPool(), input, "owner") }, { status: 201 });
  } catch (error) {
    return failure(error);
  }
}
