import { AppError } from "@/lib/errors";
import { MAX_PHOTO_BYTES, readPhoto } from "@/domains/crm/photos";
import { ownerAction, ownerUploadAction } from "@/server/actions";
import { failure, json, uuidParam } from "@/server/http";
import { getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/**
 * GET /api/people/:id/photo?v=… — la photo d'une personne, servie par SYLAS ; l'empreinte dans l'adresse permet au
 * navigateur de la garder. POST — la remplace (vérifiée sur ses octets ; action `crm.photo.set`) ; DELETE — retire
 * celle choisie dans SYLAS (`crm.photo.remove`).
 */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export async function GET(request: Request, { params }: Context) {
  try {
    await requireOwnerApi(request);
    const { id } = await params;
    const image = await readPhoto(getPool(), id);
    if (!image) throw new AppError("NOT_FOUND", "image introuvable");
    return new Response(new Uint8Array(image.bytes), {
      headers: {
        "Content-Type": image.type,
        "Content-Length": String(image.bytes.byteLength),
        "Cache-Control": "private, max-age=604800",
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
    await ownerUploadAction(request, "crm.photo.set", MAX_PHOTO_BYTES + 64 * 1024, ({ file }) => {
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
    await ownerAction(request, "crm.photo.remove", () => ({ id }));
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}
