import { AppError } from "@/lib/errors";
import { isRecentAuth } from "@/lib/auth/owner";
import { getDocument, readVaultFile } from "@/domains/documents/documents";
import { FILE_TYPES, safeFileName, type FileType } from "@/domains/documents/format";
import { openPaperlessFile } from "@/connectors/documents-accounts";
import { failure, noStore, requestMeta } from "@/server/http";
import { getKeyring, getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/**
 * GET /api/documents/:id/fichier[?telecharger=1] — ouvre (ou télécharge) le fichier d'un document.
 *
 * - coffre : connexion récente, fichier déchiffré ici, ouverture notée à l'audit ;
 * - Paperless : SYLAS va le chercher avec son jeton (le jeton reste côté serveur).
 *
 * Seuls un PDF et une image s'affichent dans le navigateur ; tout autre type
 * (venu de Paperless) est proposé en téléchargement, jamais affiché depuis
 * l'adresse de SYLAS.
 */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

function disposition(kind: "inline" | "attachment", fileName: string): string {
  const ascii = fileName.replace(/[^\x20-\x7e]/g, "_").replace(/["\\]/g, "_");
  return `${kind}; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(fileName)}`;
}

export async function GET(request: Request, { params }: Context) {
  try {
    const session = await requireOwnerApi(request);
    const { id } = await params;
    const download = new URL(request.url).searchParams.get("telecharger") === "1";
    const document = await getDocument(getPool(), id);
    if (!document) throw new AppError("NOT_FOUND");
    const headers: Record<string, string> = { ...noStore, "X-Content-Type-Options": "nosniff" };

    if (document.storage === "vault") {
      if (!isRecentAuth(session.sessionCreatedAt)) throw new AppError("RECENT_AUTH_REQUIRED");
      const file = await readVaultFile(getPool(), getKeyring(), id, "owner", requestMeta(request));
      return new Response(new Uint8Array(file.bytes), {
        headers: {
          ...headers,
          "Content-Type": file.mimeType,
          "Content-Length": String(file.bytes.length),
          "Content-Disposition": disposition(download ? "attachment" : "inline", file.fileName),
        },
      });
    }

    const remote = document.paperless
      ? await openPaperlessFile(getPool(), getKeyring(), document.paperless.connectorId, document.paperless.id)
      : null;
    if (!remote) throw new AppError("NOT_FOUND", "fichier introuvable dans Paperless");
    const type = remote.contentType.split(";")[0]!.trim().toLowerCase();
    const shown = type in FILE_TYPES && !download;
    return new Response(remote.body, {
      headers: {
        ...headers,
        "Content-Type": shown ? type : "application/octet-stream",
        ...(remote.size ? { "Content-Length": String(remote.size) } : {}),
        "Content-Disposition": disposition(
          shown ? "inline" : "attachment",
          safeFileName(document.title, (type in FILE_TYPES ? type : "application/pdf") as FileType),
        ),
      },
    });
  } catch (error) {
    return failure(error);
  }
}
