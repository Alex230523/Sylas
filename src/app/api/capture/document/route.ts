import { AppError } from "@/lib/errors";
import { MAX_FILE_BYTES } from "@/domains/documents/format";
import { queueCapture } from "@/domains/documents/imports";
import { authenticateCaptureToken } from "@/domains/tasks/capture";
import { failure, json, readUpload } from "@/server/http";
import { allowRequest } from "@/server/rate-limit";
import { getKeyring, getPool } from "@/server/runtime";

/**
 * POST /api/capture/document — Raccourci iOS « Range ce ticket ».
 *
 *   Authorization: Bearer sylas_cap_…   (jeton de portée « documents »)
 *   Corps : formulaire avec `fichier` (photo ou PDF), et facultatifs `titre`,
 *   `categorie` (facture, garantie, contrat, administratif, autre) ; ou le
 *   fichier brut.
 *
 * Le jeton ne permet QUE de déposer un document (Paperless s'il est branché,
 * sinon le coffre) ; jamais de lire quoi que ce soit, jamais un papier
 * d'identité ni un document de santé. 20 dépôts par minute au plus.
 */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const token = /^Bearer\s+(\S+)$/i.exec(request.headers.get("authorization") ?? "")?.[1] ?? "";
    const owner = token ? await authenticateCaptureToken(getPool(), token, "documents") : null;
    if (!owner) throw new AppError("UNAUTHENTICATED", "jeton absent, révoqué, ou sans la portée « documents »");
    if (!allowRequest(`capture-document:${owner.id}`, 20, 60_000)) throw new AppError("RATE_LIMITED", "trop de dépôts en une minute");
    const upload = await readUpload(request, MAX_FILE_BYTES + 1024 * 1024);
    if (!upload.file) throw new AppError("INVALID_INPUT", "aucun fichier reçu (champ « fichier »)");
    const result = await queueCapture(
      getPool(),
      getKeyring(),
      {
        fileName: upload.file.name,
        bytes: upload.file.bytes,
        title: upload.fields.titre ?? upload.fields.title ?? null,
        category: upload.fields.categorie ?? upload.fields.category ?? null,
      },
      "owner",
    );
    const where = result.destination === "paperless" ? "envoyé à Paperless" : "rangé dans le coffre";
    return json({ ok: true, id: result.id, destination: result.destination, message: `C'est noté : document ${where}.` }, { status: 201 });
  } catch (error) {
    return failure(error);
  }
}
