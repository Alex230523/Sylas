import { AppError } from "@/lib/errors";
import { objectPhoto } from "@/domains/inventory/objects";
import { ownerAction, ownerUploadAction } from "@/server/actions";
import { failure, json, uuidParam } from "@/server/http";
import { getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/**
 * GET /api/inventaire/objets/:id/photo — la photo d'un objet, servie par SYLAS (rien n'est chargé
 * depuis l'extérieur) ; POST — la remplace (fichier : JPEG, PNG ou WebP, vérifié sur
 * ses octets ; action `inventory.object.photo`) ; DELETE — l'enlève (`inventory.object.photo_remove`).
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
    const id = uuidParam((await params).id);
    await ownerUploadAction(request, "inventory.object.photo", 6 * 1024 * 1024, ({ file }) => {
      if (!file) throw new AppError("INVALID_INPUT", "aucun fichier reçu");
      return { id, bytes: file.bytes };
    });
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}

export async function DELETE(request: Request, { params }: Context) {
  try {
    const id = uuidParam((await params).id);
    await ownerAction(request, "inventory.object.photo_remove", () => ({ id }));
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}
