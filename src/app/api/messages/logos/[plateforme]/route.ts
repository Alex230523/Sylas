import { AppError } from "@/lib/errors";
import { platformLogo } from "@/domains/messages/logos";
import { failure } from "@/server/http";
import { getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/**
 * GET /api/messages/logos/:plateforme — le logo d'une plateforme, pour la pastille des conversations.
 * Servi par SYLAS depuis sa base : rien n'est chargé depuis l'extérieur, rien n'est dans le dépôt.
 */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ plateforme: string }> };

export async function GET(request: Request, { params }: Context) {
  try {
    await requireOwnerApi(request);
    const logo = await platformLogo(getPool(), (await params).plateforme);
    if (!logo) throw new AppError("NOT_FOUND", "logo introuvable");
    const etag = `"${logo.version}"`;
    const headers = {
      ETag: etag,
      // Revalidé à chaque page : un logo remplacé se voit tout de suite, sans retélécharger l'image.
      "Cache-Control": "private, no-cache",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; sandbox",
    };
    if (request.headers.get("if-none-match") === etag) return new Response(null, { status: 304, headers });
    return new Response(new Uint8Array(logo.bytes), {
      headers: { ...headers, "Content-Type": logo.type, "Content-Length": String(logo.bytes.byteLength) },
    });
  } catch (error) {
    return failure(error);
  }
}
