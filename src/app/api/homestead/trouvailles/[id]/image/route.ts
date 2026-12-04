import { AppError } from "@/lib/errors";
import { findImage } from "@/domains/homestead/finds";
import { failure, uuidParam } from "@/server/http";
import { getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/**
 * GET /api/homestead/trouvailles/:id/image — l'image de l'aperçu du lien,
 * gardée en base et servie par SYLAS : la page ne charge rien depuis le site
 * d'origine (vérifiée sur ses octets à l'arrivée : JPEG, PNG ou WebP).
 */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export async function GET(request: Request, { params }: Context) {
  try {
    await requireOwnerApi(request);
    const id = uuidParam((await params).id);
    const image = await findImage(getPool(), id);
    if (!image) throw new AppError("NOT_FOUND", "image introuvable");
    return new Response(new Uint8Array(image.bytes), {
      headers: {
        "Content-Type": image.type,
        "Content-Length": String(image.bytes.byteLength),
        "Cache-Control": "private, max-age=86400",
        "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy": "default-src 'none'; sandbox",
      },
    });
  } catch (error) {
    return failure(error);
  }
}
