import { z } from "zod";
import { runAction } from "@/actions/run";
import { authenticateCaptureToken } from "@/domains/tasks/capture";
import { AppError } from "@/lib/errors";
import { failure, json, readJson, requestMeta } from "@/server/http";
import { allowRequest } from "@/server/rate-limit";
import { getKeyring, getPool } from "@/server/runtime";

/**
 * Pièces à aller chercher dans Beeper (MSG9, étape 12A), pour la relève du Mac, avec son jeton « Messages » :
 * GET  — celles qu'Alex a demandées : la conversation, le message, la place de la pièce ; jamais une adresse de fichier ;
 * POST — { results: [{ id, error }] } : ce qui n'a pas pu venir, en un code court.
 */
export const dynamic = "force-dynamic";

async function principal(request: Request) {
  const token = /^Bearer\s+(\S+)$/i.exec(request.headers.get("authorization") ?? "")?.[1] ?? "";
  const owner = token ? await authenticateCaptureToken(getPool(), token, "messages") : null;
  if (!owner) throw new AppError("UNAUTHENTICATED", "Jeton Messages absent ou révoqué.");
  if (!allowRequest("messages-medias:" + owner.id, 60, 60000)) throw new AppError("RATE_LIMITED", "Trop de demandes.");
  return { kind: "token", scope: "messages", tokenId: owner.id } as const;
}

export async function GET(request: Request) {
  try {
    const who = await principal(request);
    return json(await runAction(getPool(), who, "messages.media.list", {}, requestMeta(request), { keyring: getKeyring }));
  } catch (error) {
    return failure(error);
  }
}

export async function POST(request: Request) {
  try {
    const who = await principal(request);
    const body = await readJson(request, z.unknown(), 16 * 1024);
    return json(await runAction(getPool(), who, "messages.media.report", body, requestMeta(request)));
  } catch (error) {
    return failure(error);
  }
}
