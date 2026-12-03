import { z } from "zod";
import { meetingNote } from "@/domains/notes/notes";
import { assertSameOrigin, failure, json, readJson } from "@/server/http";
import { getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/** POST /api/notes/reunion — la note de réunion d'un événement de l'agenda (créée depuis le modèle « Réunion » si elle n'existe pas). */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request);
    const { eventId } = await readJson(request, z.object({ eventId: z.uuid() }));
    const note = await meetingNote(getPool(), eventId, "owner");
    return json(note, { status: note.created ? 201 : 200 });
  } catch (error) {
    return failure(error);
  }
}
