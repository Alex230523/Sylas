import { AppError } from "@/lib/errors";
import { readLogo } from "@/domains/mail/logos";
import { failure, uuidParam } from "@/server/http";
import { getKeyring, getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/** GET /api/mails/logos/:id — un logo de signature, pour Alex seul (réglages, rédaction, aperçu). Une image ne change jamais. */
export const dynamic = "force-dynamic";

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    await requireOwnerApi(request);
    const logo = await readLogo(getPool(), getKeyring(), uuidParam((await params).id));
    if (!logo) throw new AppError("NOT_FOUND", "Logo introuvable.");
    return new Response(new Uint8Array(logo.bytes), {
      headers: {
        "Content-Type": logo.mimeType,
        "Content-Length": String(logo.bytes.byteLength),
        "Cache-Control": "private, max-age=86400",
        "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy": "default-src 'none'; sandbox",
      },
    });
  } catch (error) {
    return failure(error);
  }
}
