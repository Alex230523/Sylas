import { AppError } from "@/lib/errors";
import { photoThumbnail } from "@/connectors/photos-accounts";
import { failure } from "@/server/http";
import { getKeyring, getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/**
 * GET /api/voyages/photos/:assetId?taille=vignette|apercu — une photo d'un
 * voyage, lue dans Immich avec la clé de SYLAS (elle ne quitte jamais le
 * serveur). Seule une photo rattachée à un voyage est servie, et seulement
 * comme image (JPEG, WebP, AVIF, PNG) : la route n'est pas un passe-partout vers Immich.
 */
export const dynamic = "force-dynamic";

export async function GET(request: Request, { params }: { params: Promise<{ assetId: string }> }) {
  try {
    await requireOwnerApi(request);
    const { assetId } = await params;
    const size = new URL(request.url).searchParams.get("taille") === "apercu" ? "preview" : "thumbnail";
    const image = await photoThumbnail(getPool(), getKeyring(), assetId, size);
    if (!image) throw new AppError("NOT_FOUND", "photo introuvable");
    return new Response(image.body, {
      headers: {
        "Content-Type": image.contentType,
        "Content-Length": String(image.body.byteLength),
        "Cache-Control": "private, max-age=86400",
        "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy": "default-src 'none'; sandbox",
      },
    });
  } catch (error) {
    return failure(error);
  }
}
