import { AppError } from "@/lib/errors";
import { z } from "zod";
import { runAction } from "@/actions/run";
import { authenticateCaptureToken } from "@/domains/tasks/capture";
import { failure, json, readJson, requestMeta } from "@/server/http";
import { allowRequest } from "@/server/rate-limit";
import { getPool } from "@/server/runtime";

/**
 * POST /api/capture — entrée des Raccourcis iOS (« Dis Siri, note dans SYLAS… »).
 *
 *   Authorization: Bearer sylas_cap_…   (jeton créé dans Réglages › Raccourcis)
 *   { "text": "Appeler le garage demain 9h", "url": "https://…" (facultatif) }
 *
 * Pas de session ni d'en-tête Origin (un Raccourci n'est pas un navigateur) :
 * le jeton fait foi, et il ne permet QUE d'ajouter une tâche « à trier »
 * (ADR 0015) : la couche d'actions ne lui ouvre que `tasks.capture`, en « à
 * trier ». 30 captures par minute au plus. La réponse contient une phrase
 * que le Raccourci peut lire à voix haute.
 */
export const dynamic = "force-dynamic";

const WEEKDAY = new Intl.DateTimeFormat("fr-BE", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });

export async function POST(request: Request) {
  try {
    const header = request.headers.get("authorization") ?? "";
    const token = /^Bearer\s+(\S+)$/i.exec(header)?.[1] ?? "";
    const owner = token ? await authenticateCaptureToken(getPool(), token) : null;
    if (!owner) throw new AppError("UNAUTHENTICATED", "jeton de capture absent, révoqué ou inconnu");
    if (!allowRequest(`capture:${owner.id}`, 30, 60_000)) throw new AppError("RATE_LIMITED", "trop de captures en une minute");
    const body = (await readJson(request, z.record(z.string(), z.unknown()), 8 * 1024)) as Record<string, unknown>;
    const task = await runAction(
      getPool(),
      { kind: "token", scope: "capture", tokenId: owner.id },
      "tasks.capture",
      { text: body.text, url: body.url, via: "shortcut" },
      requestMeta(request),
    );
    const when = task.dueOn
      ? ` pour ${WEEKDAY.format(new Date(`${task.dueOn}T12:00:00Z`))}${task.dueTime ? ` à ${task.dueTime.replace(":", " h ")}` : ""}`
      : "";
    return json({ ok: true, id: task.id, message: `C'est noté : ${task.title}${when}.` }, { status: 201 });
  } catch (error) {
    return failure(error);
  }
}
