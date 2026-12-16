import { sharedBookCover } from "@/domains/inventory/shared-library";
import { AppError } from "@/lib/errors";
import { failure } from "@/server/http";
import { withMemberScope } from "@/lib/db/member-scope";
import { getPool } from "@/server/runtime";
import { requireMemberApi } from "@/server/session";

/**
 * GET /api/espaces/livres/:id/couverture — la couverture d'un livre, pour un
 * proche à qui Alex a ouvert l'espace « Livres » (lot 16). Une envie d'Alex
 * n'y est pas : elle répond « introuvable », comme un livre qui n'existe pas.
 */
export const dynamic = "force-dynamic";

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const session = await requireMemberApi(request, "livres");
    const id = (await params).id;
    const image = await withMemberScope(getPool(), session.userId, (db) => sharedBookCover(db, id));
    if (!image) throw new AppError("NOT_FOUND", "image introuvable");
    return new Response(new Uint8Array(image.bytes), {
      headers: {
        "Content-Type": image.type,
        "Content-Length": String(image.bytes.byteLength),
        "Cache-Control": "private, max-age=3600",
        "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy": "default-src 'none'; sandbox",
      },
    });
  } catch (error) {
    return failure(error);
  }
}
