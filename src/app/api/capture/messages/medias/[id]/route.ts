import { runAction } from "@/actions/run";
import { authenticateCaptureToken } from "@/domains/tasks/capture";
import { MEDIA_MAX_BYTES } from "@/domains/messages/medias";
import { AppError } from "@/lib/errors";
import { failure, json, readUpload, requestMeta, uuidParam } from "@/server/http";
import { allowRequest } from "@/server/rate-limit";
import { getKeyring, getPool } from "@/server/runtime";

/** POST /api/capture/messages/medias/:id — la relève du Mac dépose les octets d'une pièce demandée (20 Mo au plus). */
export const dynamic = "force-dynamic";

async function principal(request: Request) {
  const token = /^Bearer\s+(\S+)$/i.exec(request.headers.get("authorization") ?? "")?.[1] ?? "";
  const owner = token ? await authenticateCaptureToken(getPool(), token, "messages") : null;
  if (!owner) throw new AppError("UNAUTHENTICATED", "Jeton Messages absent ou révoqué.");
  if (!allowRequest("messages-medias:" + owner.id, 60, 60000)) throw new AppError("RATE_LIMITED", "Trop de demandes.");
  return { kind: "token", scope: "messages", tokenId: owner.id } as const;
}

type Context = { params: Promise<{ id: string }> };

export async function POST(request: Request, { params }: Context) {
  try {
    const who = await principal(request);
    const id = uuidParam((await params).id);
    const { file } = await readUpload(request, MEDIA_MAX_BYTES);
    if (!file) throw new AppError("INVALID_INPUT", "aucun fichier reçu");
    return json(
      await runAction(getPool(), who, "messages.media.store", { id, bytes: file.bytes }, requestMeta(request), { keyring: getKeyring }),
    );
  } catch (error) {
    return failure(error);
  }
}
