import { importSource, MAX_IMPORT_BYTES, previewImport } from "@/domains/crm/import";
import { assertSameOrigin, failure, json, readUpload } from "@/server/http";
import { importSourceOf } from "@/server/import-upload";
import { getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/** POST /api/contacts/import/apercu (fichier, sheet, mapping) — ce que l'import ferait. N'écrit rien, ne garde rien. */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request);
    const source = importSource.parse(importSourceOf(await readUpload(request, MAX_IMPORT_BYTES + 64 * 1024)));
    return json(await previewImport(getPool(), source));
  } catch (error) {
    return failure(error);
  }
}
