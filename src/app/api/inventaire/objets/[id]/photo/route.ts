import { AppError } from "@/lib/errors";
import { checkPhoto, objectPhoto, setObjectPhoto } from "@/domains/inventory/objects";
import { assertSameOrigin, failure, json, readUpload } from "@/server/http";
import { getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/**
 * GET /api/inventaire/objets/:id/photo — la photo d'un objet, servie par SYLAS (rien n'est chargé
 * depuis l'extérieur) ; POST — la remplace (fichier : JPEG, PNG ou WebP, vérifié sur
 * ses octets) ; DELETE — l'enlève.
 */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export async function GET(request: Request, { params }: Context) {
  try {
    await requireOwnerApi(request);
    const { id } = await params;
    const image = await objectPhoto(getPool(), id);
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

export async function POST(request: Request, { params }: Context) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request);
    const { id } = await params;
    const upload = await readUpload(request, 6 * 1024 * 1024);
    if (!upload.file) throw new AppError("INVALID_INPUT", "aucun fichier reçu");
    await setObjectPhoto(getPool(), id, checkPhoto(upload.file.bytes), "owner");
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}

export async function DELETE(request: Request, { params }: Context) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request);
    const { id } = await params;
    await setObjectPhoto(getPool(), id, null, "owner");
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}
