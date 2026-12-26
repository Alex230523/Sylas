import { readOutFile } from "@/domains/messages/outgoing-files";
import { authenticateCaptureToken } from "@/domains/tasks/capture";
import { AppError } from "@/lib/errors";
import { failure, uuidParam } from "@/server/http";
import { allowRequest } from "@/server/rate-limit";
import { getKeyring, getPool } from "@/server/runtime";

/**
 * GET /api/capture/messages/envois/:id — les octets du fichier d'un envoi que la relève du Mac vient de prendre, et de
 * celui-là seulement : avant, après, ou pour un autre envoi, la réponse est « introuvable ».
 */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export async function GET(request: Request, { params }: Context) {
  try {
    const token = /^Bearer\s+(\S+)$/i.exec(request.headers.get("authorization") ?? "")?.[1] ?? "";
    const owner = token ? await authenticateCaptureToken(getPool(), token, "messages") : null;
    if (!owner) throw new AppError("UNAUTHENTICATED", "Jeton Messages absent ou révoqué.");
    if (!allowRequest("messages-envois-fichier:" + owner.id, 30, 60000)) throw new AppError("RATE_LIMITED", "Trop de demandes.");
    const file = await readOutFile(getPool(), getKeyring(), { claimedSendId: uuidParam((await params).id) });
    if (!file) throw new AppError("NOT_FOUND", "introuvable");
    return new Response(new Uint8Array(file.bytes), {
      headers: {
        "Content-Type": "application/octet-stream",
        "Content-Length": String(file.bytes.length),
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    return failure(error);
  }
}
