import { createNote, noteInputSchema } from "@/domains/notes/notes";
import { assertSameOrigin, failure, json, readJson } from "@/server/http";
import { getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/** POST /api/notes — une note (vide, depuis un modèle, ou elle-même un modèle). */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request);
    const input = await readJson(request, noteInputSchema, 600 * 1024);
    return json({ id: await createNote(getPool(), input, "owner") }, { status: 201 });
  } catch (error) {
    return failure(error);
  }
}
