import { deleteGenome, MAX_GENOME_BYTES, saveGenome } from "@/domains/health/dossier";
import { AppError } from "@/lib/errors";
import { assertSameOrigin, failure, json, readUpload, requestMeta } from "@/server/http";
import { getKeyring, getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/**
 * POST   /api/medical/genome — fichier brut d'un test génétique (formulaire : file, provider, testedOn)
 * DELETE /api/medical/genome — efface le génome (les marqueurs suivis restent, sans génotype)
 * Connexion récente dans les deux cas.
 */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request, { recentAuth: true });
    const upload = await readUpload(request, MAX_GENOME_BYTES);
    if (!upload.file) throw new AppError("INVALID_INPUT", "fichier manquant");
    const result = await saveGenome(
      getPool(),
      getKeyring(),
      upload.file.bytes.toString("utf8"),
      { provider: upload.fields.provider || null, testedOn: upload.fields.testedOn || null },
      "owner",
      requestMeta(request),
    );
    return json(result, { status: 201 });
  } catch (error) {
    return failure(error);
  }
}

export async function DELETE(request: Request) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request, { recentAuth: true });
    await deleteGenome(getPool(), "owner", requestMeta(request));
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}
