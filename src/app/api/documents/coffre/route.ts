import { AppError } from "@/lib/errors";
import { storeInVault, vaultInputSchema } from "@/domains/documents/documents";
import { MAX_FILE_BYTES } from "@/domains/documents/format";
import { assertSameOrigin, failure, json, readUpload, requestMeta } from "@/server/http";
import { getKeyring, getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/**
 * POST /api/documents/coffre — range un fichier dans le coffre chiffré
 * (formulaire : fichier, titre, categorie, date, expiration, rappel, contexte).
 * Connexion récente : le coffre garde papiers d'identité et documents de santé.
 */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request, { recentAuth: true });
    const upload = await readUpload(request, MAX_FILE_BYTES + 1024 * 1024);
    if (!upload.file) throw new AppError("INVALID_INPUT", "aucun fichier reçu");
    const f = upload.fields;
    const input = vaultInputSchema.parse({
      title: f.titre,
      category: f.categorie,
      documentDate: f.date || null,
      expiresOn: f.expiration || null,
      remindDays: f.rappel ? Number(f.rappel) : undefined,
      contextId: f.contexte || null,
    });
    const id = await storeInVault(getPool(), getKeyring(), input, upload.file, "owner", requestMeta(request));
    return json({ id }, { status: 201 });
  } catch (error) {
    return failure(error);
  }
}
