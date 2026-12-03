import { bookInputSchema, createBook } from "@/domains/inventory/books";
import { assertSameOrigin, failure, json, readJson } from "@/server/http";
import { getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/** POST /api/inventaire/livres — un livre ajouté à la main (titre, auteurs…). Un ISBN déjà là rend le livre existant. */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request);
    const input = await readJson(request, bookInputSchema);
    const result = await createBook(getPool(), input, "owner");
    return json(result, { status: result.created ? 201 : 200 });
  } catch (error) {
    return failure(error);
  }
}
