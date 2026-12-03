import { retryMemo } from "@/domains/notes/memo";
import { assertSameOrigin, failure, json } from "@/server/http";
import { getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/** POST /api/notes/:id/compte-rendu — refaire le compte rendu d'un mémo dont la lecture a échoué. */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export async function POST(request: Request, { params }: Context) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request);
    const { id } = await params;
    await retryMemo(getPool(), id);
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}
