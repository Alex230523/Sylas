import { AppError } from "@/lib/errors";
import { readDraftAttachment } from "@/domains/mail/draft-attachments";
import { failure, uuidParam } from "@/server/http";
import { getKeyring, getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/**
 * GET /api/mails/redaction/:id/pieces/:pid — une pièce d'un brouillon, pour Alex seul : une image s'affiche (éditeur,
 * aperçu), tout autre fichier se télécharge. Rien n'est exécuté (sandbox, nosniff), rien n'est mis en cache partagé.
 */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string; pid: string }> };

export async function GET(request: Request, { params }: Context) {
  try {
    await requireOwnerApi(request);
    const { id, pid } = await params;
    const file = await readDraftAttachment(getPool(), getKeyring(), uuidParam(id), uuidParam(pid));
    if (!file) throw new AppError("NOT_FOUND", "Pièce jointe introuvable.");
    const image = file.mimeType.startsWith("image/") && file.mimeType !== "image/heic";
    const name = encodeURIComponent(file.filename);
    return new Response(new Uint8Array(file.bytes), {
      headers: {
        "Content-Type": image ? file.mimeType : "application/octet-stream",
        "Content-Length": String(file.bytes.byteLength),
        "Content-Disposition": `${image ? "inline" : "attachment"}; filename*=UTF-8''${name}`,
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy": "default-src 'none'; sandbox",
      },
    });
  } catch (error) {
    return failure(error);
  }
}
