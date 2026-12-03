import { z } from "zod";
import { openLibraryService } from "@/lib/env";
import { createOpenLibrary } from "@/connectors/openlibrary";
import { BOOK_FORMAT_IDS, BOOK_STATUS_IDS } from "@/domains/inventory/format";
import { addBookByIsbn } from "@/domains/inventory/scan";
import { assertSameOrigin, failure, json, readJson } from "@/server/http";
import { getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/**
 * POST /api/inventaire/livres/isbn — un ISBN scanné ou tapé devient un livre,
 * fiche et couverture lues dans Open Library (on n'y envoie que l'ISBN).
 * Livre inconnu ou Open Library en panne : `found: false`, l'écran ouvre la
 * fiche à remplir à la main.
 */
export const dynamic = "force-dynamic";

const schema = z.object({
  isbn: z.string().trim().min(10).max(20),
  status: z.enum(BOOK_STATUS_IDS).optional(),
  format: z.enum(BOOK_FORMAT_IDS).optional(),
});

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request);
    const input = await readJson(request, schema, 4096);
    const service = openLibraryService();
    const result = await addBookByIsbn(getPool(), service ? createOpenLibrary(service) : null, input.isbn, input, "owner");
    return json(result, { status: result.found && result.created ? 201 : 200 });
  } catch (error) {
    return failure(error);
  }
}
