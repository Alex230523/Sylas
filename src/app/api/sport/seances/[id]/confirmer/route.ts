import { z } from "zod";
import { confirmWorkout } from "@/domains/sport/workouts";
import { assertSameOrigin, failure, json, readJson } from "@/server/http";
import { getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/** POST /api/sport/seances/:id/confirmer { durationMinutes? } — arrivée à la salle confirmée : la séance est faite. */
export const dynamic = "force-dynamic";

const schema = z.object({ durationMinutes: z.number().int().min(1).max(600).nullish() });

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request);
    const { id } = await params;
    const input = await readJson(request, schema);
    const workout = await confirmWorkout(getPool(), id, input, "owner");
    return json({ id: workout.id, title: workout.title });
  } catch (error) {
    return failure(error);
  }
}
