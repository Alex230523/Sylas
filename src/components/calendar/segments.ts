import type { OccurrenceView } from "@/domains/calendar/events";
import { slotKey } from "@/lib/overlaps";
import { addDays, localDate, localTime, startOfLocalDay } from "@/lib/time";
import type { WeekSegment } from "./week-planner";

/**
 * Découpe les occurrences de la semaine en morceaux d'une journée (un
 * événement de 22 h à 2 h apparaît sur les deux jours). Calcul fait côté
 * serveur, à l'heure de Bruxelles, quel que soit le fuseau du navigateur.
 */
function minutesOf(instant: Date): number {
  const [h, m] = localTime(instant).split(":").map(Number) as [number, number];
  return h * 60 + m;
}

export function toWeekSegments(
  occurrences: OccurrenceView[],
  days: string[],
  plannedTasks: ReadonlyMap<string, string> = new Map(),
  /** Rendez-vous flexibles (habitude, sport) : un chevauchement n'y est qu'un avertissement (plan unique 15). */
  flexible: ReadonlySet<string> = new Set(),
  /** Créneaux nés d'une tâche déjà faite : ils gardent l'allure d'une tâche, cochée. */
  doneTasks: ReadonlyMap<string, string> = new Map(),
): WeekSegment[] {
  const segments: WeekSegment[] = [];
  for (const o of occurrences) {
    const base = {
      eventId: o.eventId,
      // Un créneau né d'une tâche se glisse vers le carnet pour l'y remettre.
      taskId: o.recurring ? null : (plannedTasks.get(o.eventId) ?? null),
      doneTaskId: o.recurring ? null : (doneTasks.get(o.eventId) ?? null),
      title: o.title,
      location: o.location,
      cancelled: o.status === "cancelled",
      pending: o.syncState !== "synced",
      contextLabel: o.contextLabel,
      contextColor: o.contextColor,
      calendarName: o.calendarName,
      // La clé de l'occurrence (plan unique 15) : ce que « Garder les deux cette fois » enregistre.
      slot: slotKey({ kind: "event", id: o.eventId, start: o.start, end: o.end }),
      flexible: flexible.has(o.eventId),
      writable: o.writable,
      recurring: o.recurring,
      // Une date d'une série : son début, proposé à la suppression dans la fenêtre (plan unique 13).
      occurrenceStart: o.recurring ? o.start.toISOString() : null,
      // Une date d'une série ouvre l'événement sur cette date (pour la supprimer seule).
      href: o.recurring ? `/agenda/evenements/${o.eventId}?occurrence=${o.start.toISOString()}` : `/agenda/evenements/${o.eventId}`,
    };
    if (o.allDay) {
      const first = localDate(o.start);
      const last = localDate(o.end);
      for (const day of days) {
        if (day >= first && (day < last || (day === first && last <= first))) {
          segments.push({
            ...base,
            key: `${o.eventId}-${o.start.toISOString()}-${day}`,
            date: day,
            startMinutes: 0,
            endMinutes: 1440,
            timeLabel: "Journée",
            allDay: true,
            movable: false,
          });
        }
      }
      continue;
    }
    const timeLabel = `${localTime(o.start)}–${localTime(o.end)}`;
    // Plan unique 14 : se déplace à la souris un rendez-vous simple, d'un seul jour, dans un calendrier modifiable.
    // Une date d'une série, un créneau né d'une tâche (il se glisse vers le carnet) ou un événement annulé, non.
    const sameDay =
      localDate(o.start) === localDate(o.end) || (localTime(o.end) === "00:00" && localDate(o.end) === addDays(localDate(o.start), 1));
    const movable = o.writable && !o.recurring && !base.taskId && o.status !== "cancelled" && sameDay;
    for (const day of days) {
      const dayStart = startOfLocalDay(day);
      const dayEnd = startOfLocalDay(addDays(day, 1));
      const touches = o.start < dayEnd && (o.end > dayStart || (o.end.getTime() === o.start.getTime() && o.start >= dayStart));
      if (!touches) continue;
      const segStart = o.start > dayStart ? o.start : dayStart;
      const segEnd = o.end < dayEnd ? o.end : dayEnd;
      segments.push({
        ...base,
        key: `${o.eventId}-${o.start.toISOString()}-${day}`,
        date: day,
        startMinutes: minutesOf(segStart),
        endMinutes: segEnd.getTime() === dayEnd.getTime() ? 1440 : minutesOf(segEnd),
        timeLabel,
        allDay: false,
        movable,
      });
    }
  }
  return segments;
}
