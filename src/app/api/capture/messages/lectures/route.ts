import { z } from "zod";
import { AppError } from "@/lib/errors";
import { runAction } from "@/actions/run";
import { authenticateCaptureToken } from "@/domains/tasks/capture";
import { failure, json, readJson, requestMeta } from "@/server/http";
import { allowRequest } from "@/server/rate-limit";
import { getKeyring, getPool } from "@/server/runtime";

/**
 * Lectures à reporter dans Beeper (MSG8), pour la relève du Mac, avec son jeton « Messages » :
 * GET  — les conversations à marquer lues (identifiant natif, jamais un contenu) ;
 * POST — { results: [{ id, ok, error? }] } : ce qui a été fait. Un code d'erreur court, jamais un texte de la source.
 */
export const dynamic = "force-dynamic";

async function principal(request: Request) {
  const token = /^Bearer\s+(\S+)$/i.exec(request.headers.get("authorization") ?? "")?.[1] ?? "";
  const owner = token ? await authenticateCaptureToken(getPool(), token, "messages") : null;
  if (!owner) throw new AppError("UNAUTHENTICATED", "Jeton Messages absent ou révoqué.");
  if (!allowRequest("messages-lectures:" + owner.id, 30, 60000)) throw new AppError("RATE_LIMITED", "Trop de demandes.");
  return { kind: "token", scope: "messages", tokenId: owner.id } as const;
}

export async function GET(request: Request) {
  try {
    const who = await principal(request);
    const result = await runAction(getPool(), who, "messages.read_marks.list", {}, requestMeta(request), { keyring: getKeyring });
    return json(result, { headers: { "cache-control": "no-store" } });
  } catch (error) {
    return failure(error);
  }
}

export async function POST(request: Request) {
  try {
    const who = await principal(request);
    const body = await readJson(request, z.unknown(), 64 * 1024);
    return json(await runAction(getPool(), who, "messages.read_marks.report", body, requestMeta(request)));
  } catch (error) {
    return failure(error);
  }
}
