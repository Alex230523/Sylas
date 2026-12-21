import { AppError } from "@/lib/errors";
import { getWallpaper, MAX_WALLPAPER_BYTES } from "@/domains/appearance/appearance";
import { ownerAction, ownerUploadAction } from "@/server/actions";
import { failure, json } from "@/server/http";
import { getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/**
 * GET — l'image de fond importée, servie par SYLAS seul (rien depuis l'extérieur) ; POST — la remplace
 * (JPEG, PNG ou WebP vérifié sur ses octets) ; DELETE — la retire (le fond intégré revient).
 */
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    await requireOwnerApi(request);
    const image = await getWallpaper(getPool());
    if (!image) throw new AppError("NOT_FOUND", "aucune image de fond");
    return new Response(new Uint8Array(image.bytes), {
      headers: {
        "Content-Type": image.mime,
        "Content-Length": String(image.bytes.byteLength),
        // L'adresse porte l'empreinte de l'image (?v=…) : elle change quand l'image change.
        "Cache-Control": "private, max-age=31536000, immutable",
        "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy": "default-src 'none'; sandbox",
      },
    });
  } catch (error) {
    return failure(error);
  }
}

export async function POST(request: Request) {
  try {
    const result = await ownerUploadAction(request, "appearance.wallpaper.set", MAX_WALLPAPER_BYTES + 64 * 1024, ({ file }) => {
      if (!file) throw new AppError("INVALID_INPUT", "aucun fichier reçu");
      return { bytes: file.bytes };
    });
    return json(result);
  } catch (error) {
    return failure(error);
  }
}

export async function DELETE(request: Request) {
  try {
    return json(await ownerAction(request, "appearance.wallpaper.remove", () => ({})));
  } catch (error) {
    return failure(error);
  }
}
