import { removeWorkout, updateWorkout, workoutPatchSchema } from "@/domains/sport/workouts";
import { assertSameOrigin, failure, json, readJson } from "@/server/http";
import { getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/**
 * PATCH /api/sport/seances/:id — ce qu'Alex corrige (sport, séance de la
 * rotation, version allégée, ressenti, notes, matériel, durée, distance).
 * DELETE — retire la séance du journal (un renvoi d'Apple Santé ne la fait pas revenir).
 */
export const dynamic = "force-dynamic";

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request);
    const { id } = await params;
    const input = await readJson(request, workoutPatchSchema);
    const workout = await updateWorkout(getPool(), id, input, "owner");
    return json({ id: workout.id, title: workout.title });
  } catch (error) {
    return failure(error);
  }
}

export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request);
    const { id } = await params;
    await removeWorkout(getPool(), id, "owner");
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}
