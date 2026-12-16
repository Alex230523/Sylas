import { photoThumbnail } from "@/connectors/photos-accounts";
import { isSharedTripPhoto } from "@/domains/travel/shared-trips";
import { AppError } from "@/lib/errors";
import { failure } from "@/server/http";
import { withMemberScope } from "@/lib/db/member-scope";
import { getKeyring, getPool } from "@/server/runtime";
import { requireMemberApi } from "@/server/session";

/**
 * GET /api/espaces/vacances/:id/photos/:assetId?taille=vignette|apercu — une
 * photo d'un voyage partagé avec ce proche (lot 16), lue dans Immich avec la
 * clé de SYLAS. Toute autre photo répond « introuvable » : la route n'est pas
 * un passe-partout vers Immich ni vers les autres voyages d'Alex.
 */
export const dynamic = "force-dynamic";

export async function GET(request: Request, { params }: { params: Promise<{ id: string; assetId: string }> }) {
  try {
    const session = await requireMemberApi(request, "vacances");
    const { id, assetId } = await params;
    const pool = getPool();
    if (!(await withMemberScope(pool, session.userId, (db) => isSharedTripPhoto(db, session.userId, id, assetId))))
      throw new AppError("NOT_FOUND", "photo introuvable");
    const size = new URL(request.url).searchParams.get("taille") === "apercu" ? "preview" : "thumbnail";
    const image = await photoThumbnail(pool, getKeyring(), assetId, size);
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
