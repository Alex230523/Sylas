import { AppError } from "@/lib/errors";
import { localDate } from "@/lib/time";
import { readinessSuggestsLight } from "@/domains/sport/readiness";
import { getReadiness } from "@/domains/sport/readiness-store";
import { spokenMinutes } from "@/domains/sport/checkins";
import { arrivalSchema, recordArrival } from "@/domains/sport/workouts";
import { authenticateCaptureToken } from "@/domains/tasks/capture";
import { failure, json, readJson } from "@/server/http";
import { allowRequest } from "@/server/rate-limit";
import { getPool } from "@/server/runtime";

/**
 * POST /api/capture/sport — Raccourci iOS « en arrivant à la Basic-Fit »
 * (automatisation personnelle « Arrivée », ADR 0028).
 *
 *   Authorization: Bearer sylas_cap_…   (jeton de portée « sport »)
 *   Corps JSON facultatif : { "lieu": "Basic-Fit Liège" }
 *
 * Le jeton ne permet QUE de noter une arrivée : une séance « à confirmer »
 * avec la séance suivante de la rotation. La réponse contient une phrase que
 * le Raccourci peut afficher ; elle ne dit rien de la forme du jour au-delà
 * de « version allégée proposée » (rien de médical sur un écran verrouillé).
 */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const token = /^Bearer\s+(\S+)$/i.exec(request.headers.get("authorization") ?? "")?.[1] ?? "";
    const owner = token ? await authenticateCaptureToken(getPool(), token, "sport") : null;
    if (!owner) throw new AppError("UNAUTHENTICATED", "jeton absent, révoqué, ou sans la portée « Sport »");
    if (!allowRequest(`capture-sport:${owner.id}`, 10, 60_000)) throw new AppError("RATE_LIMITED", "trop d'arrivées en une minute");
    const input = await readJson(request, arrivalSchema, 4 * 1024);
    const pool = getPool();
    const result = await recordArrival(pool, input, "owner");
    const readiness = await getReadiness(pool, localDate());
    const light = readiness && readinessSuggestsLight(readiness.level) ? " Version allégée proposée (voir SYLAS)." : "";
    const what = result.routine ? `Séance ${result.routine.name}.` : "Séance notée.";
    // Un passage de plus pendant la séance : on dit où en est le compteur, pour que le Raccourci puisse l'afficher.
    const counter = result.estimate
      ? ` Passage ${result.checkins} : environ ${spokenMinutes(result.estimate.minutes)} sur place.`
      : result.checkins > 1
        ? ` Passage ${result.checkins} noté.`
        : "";
    const message = result.created ? `${what} Bonne séance !${light}` : `Arrivée déjà notée. ${what}${counter}`;
    return json({ ok: true, id: result.workout.id, created: result.created, message }, { status: result.created ? 201 : 200 });
  } catch (error) {
    return failure(error);
  }
}
