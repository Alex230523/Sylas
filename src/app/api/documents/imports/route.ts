import { mailImportSchema, requestMailImport } from "@/domains/documents/imports";
import { assertSameOrigin, failure, json, readJson, requestMeta } from "@/server/http";
import { getKeyring, getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/**
 * POST /api/documents/imports { mailItemId, attachmentId, category, title? } —
 * « Ranger cette pièce jointe ». Le fichier est téléchargé par le connecteur
 * du compte mail dans la minute, puis rangé (coffre ou Paperless).
 */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request);
    const input = await readJson(request, mailImportSchema);
    const result = await requestMailImport(getPool(), getKeyring(), input, "owner", requestMeta(request));
    return json(result, { status: 201 });
  } catch (error) {
    return failure(error);
  }
}
