import { z } from "zod";
import { busyBetween } from "@/domains/calendar/events";
import { flexibleEvents } from "@/domains/calendar/overlaps";
import { slotKey } from "@/lib/overlaps";
import { failure, json } from "@/server/http";
import { getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/**
 * GET /api/agenda/occupation?debut=…&fin=… — les rendez-vous qui occupent
 * déjà ce moment (lecture seule), pour l'alerte « tu as déjà… » quand Alex
 * choisit une date et une heure pour une tâche, et (plan unique 15) avant de
 * créer un rendez-vous par-dessus : leur clé d'occurrence et s'ils sont flexibles.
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
    const pool = getPool();
    const busy = await busyBetween(pool, new Date(debut), new Date(fin));
    // Plan unique 15 : la clé de chaque occurrence (pour « Garder les deux cette fois ») et si elle est flexible.
    const flexible = await flexibleEvents(
      pool,
      busy.timed.map((b) => b.eventId),
    );
    return json({
      timed: busy.timed.map((b) => ({
        title: b.title,
        start: b.start.toISOString(),
        end: b.end.toISOString(),
        key: slotKey({ kind: "event", id: b.eventId, start: b.start, end: b.end }),
        flexible: flexible.has(b.eventId),
      })),
      allDay: busy.allDay,
    });
  } catch (error) {
    return failure(error);
  }
}
