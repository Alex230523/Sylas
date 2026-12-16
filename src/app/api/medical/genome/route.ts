import { MAX_GENOME_BYTES } from "@/domains/health/dossier";
import { AppError } from "@/lib/errors";
import { failure, json } from "@/server/http";
import { ownerAction, ownerUploadAction } from "@/server/actions";

/**
 * POST   /api/medical/genome — fichier brut d'un test génétique (formulaire : file, provider, testedOn) — `health.genome.save`
 * DELETE /api/medical/genome — efface le génome (les marqueurs suivis restent, sans génotype) — `health.genome.delete`
 * Connexion récente dans les deux cas.
 */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const result = await ownerUploadAction(request, "health.genome.save", MAX_GENOME_BYTES, ({ file, fields }) => {
      if (!file) throw new AppError("INVALID_INPUT", "fichier manquant");
      return { fileText: file.bytes.toString("utf8"), provider: fields.provider || null, testedOn: fields.testedOn || null };
    });
    return json(result, { status: 201 });
  } catch (error) {
    return failure(error);
  }
}

export async function DELETE(request: Request) {
  try {
    await ownerAction(request, "health.genome.delete", () => ({}));
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}
