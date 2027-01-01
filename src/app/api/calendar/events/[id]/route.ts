import { eventNature } from "@/automations/event-task";
import { getCalendarEvent } from "@/domains/calendar/events";
import { AppError } from "@/lib/errors";
import { addDays, localDate, localTime } from "@/lib/time";
import { failure, json, uuidParam } from "@/server/http";
import { ownerAction } from "@/server/actions";
import { getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/**
 * GET    /api/calendar/events/:id — l'événement pour la fenêtre de l'agenda (plan unique 13), dans la forme
 *        du formulaire de modification ; lecture seule
 * PATCH  /api/calendar/events/:id — modifie l'événement (série : titre, lieu, notes seulement) — `calendar.event.update`
 * DELETE /api/calendar/events/:id — le supprime (dans Apple Calendar aussi ; série entière) — `calendar.event.delete`
 * DELETE /api/calendar/events/:id?occurrence=<début ISO>&portee=this|following|all — une date d'une série,
 *        cette date et les suivantes, ou toute la série — `calendar.occurrence.delete`
 */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export async function GET(request: Request, { params }: Context) {
  try {
    await requireOwnerApi(request);
    const id = uuidParam((await params).id);
    const event = await getCalendarEvent(getPool(), id);
    if (!event) throw new AppError("NOT_FOUND", "événement introuvable");
    const startDate = localDate(event.start);
    return json({
      event: {
        id: event.id,
        title: event.title,
        notes: event.notes,
        location: event.location,
        allDay: event.allDay,
        recurring: event.recurring,
        writable: event.writable,
        cancelled: event.status === "cancelled",
        calendarName: event.calendarName,
        startDate,
        startTime: event.allDay ? "09:00" : localTime(event.start),
        // Comme la fiche : le dernier jour d'un événement « journée entière », pas le lendemain.
        endDate: event.allDay ? addDays(localDate(event.end), -1) : localDate(event.end),
        endTime: event.allDay ? "10:00" : localTime(event.end),
      },
      // Tâche ou événement, et si le bloc peut changer de nature (automations/event-task.ts).
      nature: await eventNature(getPool(), id),
    });
  } catch (error) {
    return failure(error);
  }
}

export async function PATCH(request: Request, { params }: Context) {
  try {
    const id = uuidParam((await params).id);
    return json({ event: await ownerAction(request, "calendar.event.update", (patch) => ({ id, patch })) });
  } catch (error) {
    return failure(error);
  }
}

export async function DELETE(request: Request, { params }: Context) {
  try {
    const id = uuidParam((await params).id);
    const query = new URL(request.url).searchParams;
    if (query.has("occurrence")) {
      const occurrence = { id, occurrence: query.get("occurrence"), scope: query.get("portee") };
      return json(await ownerAction(request, "calendar.occurrence.delete", () => occurrence));
    }
    await ownerAction(request, "calendar.event.delete", () => ({ id }));
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}
