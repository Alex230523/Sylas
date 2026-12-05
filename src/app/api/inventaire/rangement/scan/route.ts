import { openLibraryService } from "@/lib/env";
import { createOpenLibrary } from "@/connectors/openlibrary";
import { scanShelfSchema, scanToShelf } from "@/domains/inventory/library";
import { assertSameOrigin, failure, json, readJson } from "@/server/http";
import { getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/**
 * POST /api/inventaire/rangement/scan — « Je range cette étagère » : le livre
 * scanné se pose au bout de l'étagère (ajouté d'abord depuis Open Library s'il
 * est inconnu ; on n'y envoie que l'ISBN).
 */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request);
    const input = await readJson(request, scanShelfSchema, 1024);
    const service = openLibraryService();
    return json(await scanToShelf(getPool(), service ? createOpenLibrary(service) : null, input, "owner"));
  } catch (error) {
    return failure(error);
  }
}
