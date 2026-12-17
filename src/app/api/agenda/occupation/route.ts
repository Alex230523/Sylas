import { z } from "zod";
import { busyBetween } from "@/domains/calendar/events";
import { failure, json } from "@/server/http";
import { getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/**
 * GET /api/agenda/occupation?debut=…&fin=… — les rendez-vous qui occupent
 * déjà ce moment (lecture seule), pour l'alerte « tu as déjà… » quand Alex
 * choisit une date et une heure pour une tâche.
 */
export const dynamic = "force-dynamic";

const query = z
  .object({ debut: z.iso.datetime({ offset: true }), fin: z.iso.datetime({ offset: true }) })
  .refine((q) => new Date(q.fin) > new Date(q.debut), "la fin doit suivre le début")
  .refine((q) => new Date(q.fin).getTime() - new Date(q.debut).getTime() <= 24 * 3600_000, "une journée au plus");

export async function GET(request: Request) {
  try {
    await requireOwnerApi(request);
    const params = Object.fromEntries(new URL(request.url).searchParams);
    const { debut, fin } = query.parse(params);
    const busy = await busyBetween(getPool(), new Date(debut), new Date(fin));
    return json({
      timed: busy.timed.map((b) => ({ title: b.title, start: b.start.toISOString(), end: b.end.toISOString() })),
      allDay: busy.allDay,
    });
  } catch (error) {
    return failure(error);
  }
}
