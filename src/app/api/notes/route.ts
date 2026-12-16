import { NOTE_MAX_BYTES } from "@/actions/notes";
import { failure, json } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** POST /api/notes — écrit une note. Action `notes.note.create`. */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    return json(await ownerAction(request, "notes.note.create", (body) => body, { maxBytes: NOTE_MAX_BYTES }), { status: 201 });
  } catch (error) {
    return failure(error);
  }
}
