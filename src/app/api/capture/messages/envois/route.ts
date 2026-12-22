import { z } from "zod";
import { AppError } from "@/lib/errors";
import { runAction } from "@/actions/run";
import { authenticateCaptureToken } from "@/domains/tasks/capture";
import { failure, json, readJson, requestMeta } from "@/server/http";
import { allowRequest } from "@/server/rate-limit";
import { getKeyring, getPool } from "@/server/runtime";

/**
 * Réponses à envoyer depuis Beeper (MSG9), pour la relève du Mac, avec son jeton « Messages » :
 * GET  — les réponses à envoyer, prises une fois (identifiant natif et texte, pour ce jeton seulement) ;
 * POST — { results: [{ id, outcome, nativeId?, error? }] } : ce qui est parti. Un code court, jamais un texte de la source.
 */
export const dynamic = "force-dynamic";

async function principal(request: Request) {
  const token = /^Bearer\s+(\S+)$/i.exec(request.headers.get("authorization") ?? "")?.[1] ?? "";
  const owner = token ? await authenticateCaptureToken(getPool(), token, "messages") : null;
  if (!owner) throw new AppError("UNAUTHENTICATED", "Jeton Messages absent ou révoqué.");
  if (!allowRequest("messages-envois:" + owner.id, 30, 60000)) throw new AppError("RATE_LIMITED", "Trop de demandes.");
  return { kind: "token", scope: "messages", tokenId: owner.id } as const;
}

export async function GET(request: Request) {
  try {
    const who = await principal(request);
    const result = await runAction(getPool(), who, "messages.sends.claim", {}, requestMeta(request), { keyring: getKeyring });
    return json(result, { headers: { "cache-control": "no-store" } });
  } catch (error) {
    return failure(error);
  }
}

export async function POST(request: Request) {
  try {
    const who = await principal(request);
    const body = await readJson(request, z.unknown(), 64 * 1024);
    return json(await runAction(getPool(), who, "messages.sends.report", body, requestMeta(request), { keyring: getKeyring }));
  } catch (error) {
    return failure(error);
  }
}
