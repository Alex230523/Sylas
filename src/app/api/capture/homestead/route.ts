import { z } from "zod";
import { AppError } from "@/lib/errors";
import { runAction } from "@/actions/run";
import { authenticateCaptureToken } from "@/domains/tasks/capture";
import { failure, json, readJson, requestMeta } from "@/server/http";
import { allowRequest } from "@/server/rate-limit";
import { getPool } from "@/server/runtime";

/**
 * POST /api/capture/homestead — Raccourcis iOS « Pour le Homestead »
 * (feuille de partage) et « Dis Siri, Homestead » (dictée) (ADR 0038).
 *
 *   Authorization: Bearer sylas_cap_…   (jeton de portée « Homestead »)
 *   Corps JSON : { "texte": "lien et/ou phrase", "source": "partage" | "dictee" }
 *
 * Le jeton ne permet QUE de déposer une trouvaille « à trier » : jamais d'en
 * lire une (action `homestead.find.capture`, seule ouverte à la portée
 * « homestead »). La réponse ne répète pas le contenu.
 */
export const dynamic = "force-dynamic";

const bodySchema = z.object({
  texte: z.string().trim().min(1, "rien à ranger").max(4000),
  source: z.enum(["partage", "dictee"]).default("partage"),
});

export async function POST(request: Request) {
  try {
    const token = /^Bearer\s+(\S+)$/i.exec(request.headers.get("authorization") ?? "")?.[1] ?? "";
    const owner = token ? await authenticateCaptureToken(getPool(), token, "homestead") : null;
    if (!owner) throw new AppError("UNAUTHENTICATED", "jeton absent, révoqué, ou sans la portée « Homestead »");
    if (!allowRequest(`capture-homestead:${owner.id}`, 30, 60_000)) throw new AppError("RATE_LIMITED", "trop d'envois en une minute");
    const body = await readJson(request, bodySchema, 32 * 1024);
    const result = await runAction(
      getPool(),
      { kind: "token", scope: "homestead", tokenId: owner.id },
      "homestead.find.capture",
      { input: body.texte, via: body.source === "dictee" ? "voice" : "share" },
      requestMeta(request),
    );
    const message = result.created ? "Rangé dans « À trier » du Homestead." : "Déjà dans tes trouvailles.";
    return json({ ok: true, id: result.id, message }, { status: result.created ? 201 : 200 });
  } catch (error) {
    return failure(error);
  }
}
