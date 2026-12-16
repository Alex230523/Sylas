import { failure, json } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** POST /api/notes/reunion — la note de réunion d'un événement de l'agenda (créée depuis le modèle « Réunion » si elle n'existe pas). Action `notes.meeting_note.open`. */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const note = await ownerAction(request, "notes.meeting_note.open");
    return json(note, { status: note.created ? 201 : 200 });
  } catch (error) {
    return failure(error);
  }
}
