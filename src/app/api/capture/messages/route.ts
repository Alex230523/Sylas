import { z } from "zod";
import { AppError } from "@/lib/errors";
import { runAction } from "@/actions/run";
import { takeCatchup } from "@/domains/messages/relay";
import { authenticateCaptureToken } from "@/domains/tasks/capture";
import { failure, json, readJson, requestMeta } from "@/server/http";
import { allowRequest } from "@/server/rate-limit";
import { getPool, getKeyring } from "@/server/runtime";

export async function POST(request: Request) {
  try {
    const token = /^Bearer\s+(\S+)$/i.exec(request.headers.get("authorization") ?? "")?.[1] ?? "";
    const owner = token ? await authenticateCaptureToken(getPool(), token, "messages") : null;
    if (!owner) throw new AppError("UNAUTHENTICATED", "Jeton Messages absent ou révoqué.");
    if (!allowRequest("messages:" + owner.id, 30, 60000)) throw new AppError("RATE_LIMITED", "Trop de lots reçus.");
    const body = await readJson(request, z.unknown(), 512 * 1024);
    if (z.strictObject({ check: z.literal(true) }).safeParse(body).success) {
      // La vérification du jeton, à chaque passage de la relève : c'est là qu'une demande de rattrapage lui est
      // remise, une seule fois (31/12/2026). Une relève plus ancienne ignore ce champ.
      const rewindHours = await takeCatchup(getPool());
      return json(rewindHours ? { ok: true, rewindHours } : { ok: true });
    }
    const principal = { kind: "token", scope: "messages", tokenId: owner.id } as const;
    // Bilan d'un passage (agent 2.x) : états par compte, sans contenu. Le reste est un lot de messages.
    if (body && typeof body === "object" && "status" in body) {
      await runAction(getPool(), principal, "messages.relay.report", body, requestMeta(request));
      return json({ ok: true });
    }
    // Contrat 2 (agent mis à jour) : conversations durables ; sinon le contrat 1, messages isolés.
    const name = body && typeof body === "object" && "version" in body ? "messages.receive_threads" : "messages.receive";
    const result = await runAction(getPool(), principal, name, body, requestMeta(request), { keyring: getKeyring });
    return json({ ok: true, added: result.added });
  } catch (error) {
    return failure(error);
  }
}
