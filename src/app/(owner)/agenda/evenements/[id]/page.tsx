import { plannedSessionOfEvent } from "@/domains/sport/planning";
import { SourceLinks } from "@/components/transform/source-links";
import Link from "@/components/link";
import { notFound } from "next/navigation";
import { formatDateTime, formatDayLong } from "@/components/format";
import { ContextChip, Empty, Panel } from "@/components/hud";
import { EventEditor, LinkedTaskForm } from "@/components/calendar/event-form";
import { NatureSwitch } from "@/components/calendar/nature-switch";
import { eventNature } from "@/automations/event-task";
import { listLinks } from "@/lib/items/links";
import { shoppingListsOfEvent } from "@/domains/health/shopping-lists";
import { addDays, localDate, localTime, startOfLocalDay } from "@/lib/time";
import { eventConflict, eventOccurrences, getCalendarEvent, type ConflictVersion } from "@/domains/calendar/events";
import { ConflictPanel } from "@/components/calendar/conflict-panel";
import { MeetingNoteButton } from "@/components/notes/note-forms";
import { meetingNotesFor } from "@/domains/notes/notes";
import { listModules } from "@/lib/modules/settings";
import { listContexts } from "@/lib/contexts/contexts";
import { EventContextForm, EventHabitForm } from "@/components/calendar/event-links";
import { eventContextSuggestions, eventPeople, linkedHabits } from "@/domains/calendar/event-links";
import { habitBoard } from "@/domains/journal/habits";
import { tripsCovering } from "@/domains/travel/trips";
import { occurrenceParticipants, participationOccurrence, startedOccurrences } from "@/domains/calendar/participants";
import { EventParticipants } from "@/components/calendar/participants";
import { getPool } from "@/server/runtime";
import { requireOwnerPage } from "@/server/session";

export const metadata = { title: "Événement" };

const SYNC_LABELS = {
  synced: "Synchronisé avec Apple Calendar",
  pending_create: "Création en cours d'envoi",
  pending_update: "Modification en cours d'envoi",
  pending_delete: "Suppression en cours d'envoi",
} as const;

/** Un événement : détail, modification, tâches de préparation et de suivi. */
export default async function EventPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ occurrence?: string }>;
}) {
  await requireOwnerPage();
  const { id } = await params;
  const pool = getPool();
  const event = await getCalendarEvent(pool, id);
  if (!event) notFound();
  // Une date d'une série, ouverte depuis l'agenda : on la propose d'office à la suppression.
  const asked = new Date((await searchParams).occurrence ?? "");
  const askedValid = !Number.isNaN(asked.getTime());
  const dayAgo = startOfLocalDay(addDays(localDate(), -1));
  const occurrences = event.recurring ? await eventOccurrences(pool, id, askedValid && asked < dayAgo ? asked : dayAgo) : [];
  const selected = askedValid ? (occurrences.find((o) => o.start.getTime() === asked.getTime())?.start.toISOString() ?? null) : null;
  const [links, modules, conflict, contexts, people, suggestions, habitIds, habits] = await Promise.all([
    listLinks(pool, id),
    listModules(pool),
    eventConflict(pool, id),
    listContexts(pool),
    eventPeople(pool, id),
    eventContextSuggestions(pool, id),
    linkedHabits(pool, [id]),
    habitBoard(pool),
  ]);
  // V7 C8 : les participants d'UNE occurrence ; une série n'est jamais marquée en entier.
  const participation = await participationOccurrence(pool, id, askedValid ? asked : null);
  const participants = participation ? await occurrenceParticipants(pool, id, participation) : null;
  const pastOccurrences = event.recurring ? await startedOccurrences(pool, id, 6) : [];
  const when = (v: ConflictVersion) =>
    v.allDay
      ? formatDayLong(localDate(v.start))
      : `${formatDateTime(v.start)} → ${localDate(v.end) === localDate(v.start) ? localTime(v.end) : formatDateTime(v.end)}`;
  const conflictRows = conflict?.mine
    ? [
        { label: "Titre", mine: conflict.mine.title, theirs: conflict.theirs.title },
        { label: "Quand", mine: when(conflict.mine), theirs: when(conflict.theirs) },
        { label: "Lieu", mine: conflict.mine.location ?? "", theirs: conflict.theirs.location ?? "" },
        { label: "Notes", mine: conflict.mine.notes ?? "", theirs: conflict.theirs.notes ?? "" },
      ]
    : [];
  // Lot 7 : la note de réunion de l'événement, si le module Notes est actif.
  const notesOn = modules.find((m) => m.id === "notes")?.enabled ?? false;
  const meetingNoteId = notesOn ? ((await meetingNotesFor(pool, [id])).get(id) ?? null) : null;
  // Plan unique 42 : une séance prévue a sa propre place (ci-dessous) ; les autres liens restent ceux de la préparation.
  const related = links.filter(
    (l) => ["prepares", "follows_up", "planned_in"].includes(l.relation) && !l.outgoing && l.item.kind !== "workout",
  );
  // Listes de courses reliées à ce rendez-vous (ADR 0080).
  const shoppingLists = await shoppingListsOfEvent(pool, id);
  // Tâche ou événement, et si le bloc peut changer de nature.
  const nature = await eventNature(pool, id);
  const session = await plannedSessionOfEvent(pool, id);
  const sessionDone = session ? null : links.find((l) => l.relation === "planned_in" && !l.outgoing && l.item.kind === "workout");
  const startDate = localDate(event.start);
  const lastDay = event.allDay ? addDays(localDate(event.end), -1) : localDate(event.end);
  // Échéance proposée pour une tâche de préparation : la veille, mais jamais dans le passé.
  const today = localDate();
  const prepDate = addDays(startDate, -1) < today ? today : addDays(startDate, -1);
  // Plan unique 03 : l'habitude reliée se coche d'ici le jour où le rendez-vous a lieu (une série : son occurrence du jour).
  const linkedHabit = habits.find((h) => h.habit.id === habitIds.get(id)) ?? null;
  const happensToday = event.recurring ? occurrences.some((o) => localDate(o.start) === today) : startDate <= today && today <= lastDay;
  // Vacances se gère dans Voyages : un rendez-vous de vacances mène au séjour qui le couvre.
  const contextOf = contexts.find((c) => c.id === event.contextId);
  const vacation = contextOf && (contextOf.id === "vacances" || contextOf.parent_id === "vacances");
  const trip = vacation ? ((await tripsCovering(pool, startDate, lastDay))[0] ?? null) : null;
  const labelOf = (contextId: string) => contexts.find((c) => c.id === contextId)?.label ?? contextId;

  return (
    <div className="stack">
      <div>
        <p className="mono tiny muted">
          <Link href={`/agenda?semaine=${startDate}`}>Agenda</Link> / {event.calendarName}
        </p>
        <h1 className="page-title detail-title">{event.title}</h1>
        <SourceLinks itemId={event.id} />
        <div className="cluster">
          {event.contextLabel && <ContextChip label={event.contextLabel} color={event.contextColor} />}
          {event.status === "cancelled" && <span className="chip">Annulé</span>}
          {event.recurring && <span className="chip">Répété</span>}
          <span className="mono tiny muted">{SYNC_LABELS[event.syncState]}</span>
          <Link
            className="btn small"
            href={`/agenda/evenements/${event.id}/preparer${selected ? `?occurrence=${encodeURIComponent(selected)}` : ""}`}
          >
            Préparer
          </Link>
          {notesOn && <MeetingNoteButton eventId={event.id} existing={meetingNoteId} />}
        </div>
        <p style={{ marginTop: 10 }}>
          {event.allDay
            ? lastDay === startDate
              ? `${formatDayLong(startDate)}, journée entière`
              : `Du ${formatDayLong(startDate)} au ${formatDayLong(lastDay)}`
            : `${formatDateTime(event.start)} → ${formatDateTime(event.end)}`}
          {event.location && ` · ${event.location}`}
        </p>
      </div>
      {conflict && (
        <Panel id="conflit" title="Conflit avec Apple Calendar" span={12}>
          <ConflictPanel eventId={event.id} conflictId={conflict.id} operation={conflict.operation} rows={conflictRows} />
        </Panel>
      )}
      {(session || sessionDone) && (
        <Panel id="seance" title="Séance" span={12}>
          <p style={{ margin: 0 }}>
            {session ? (
              <>
                Séance prévue : <Link href={`/sport/seances/${session.workoutId}`}>{session.name}</Link>
                {session.state === "cancelled" ? " (annulée)" : ""}. Le détail reste dans Sport : il ne part pas vers Apple Calendar.
              </>
            ) : (
              <>
                Séance faite : <Link href={`/sport/seances/${sessionDone!.item.id}`}>{sessionDone!.item.title}</Link>.
              </>
            )}
          </p>
        </Panel>
      )}
      <div className="g">
        <Panel id="modifier" title="Modifier" span={7}>
          <EventEditor
            event={{
              id: event.id,
              title: event.title,
              notes: event.notes,
              location: event.location,
              allDay: event.allDay,
              recurring: event.recurring,
              writable: event.writable,
              startDate,
              startTime: event.allDay ? "09:00" : localTime(event.start),
              endDate: lastDay,
              endTime: event.allDay ? "10:00" : localTime(event.end),
            }}
            occurrences={occurrences.map((o) => ({
              start: o.start.toISOString(),
              label: event.allDay ? formatDayLong(localDate(o.start)) : formatDateTime(o.start),
            }))}
            selected={selected}
          />
          <hr className="divider" />
          <NatureSwitch eventId={event.id} nature={nature} />
        </Panel>
        <Panel id="rangement" title="Casquette et personnes" span={7}>
          <div className="stack">
            {vacation && (
              <p className="tiny" style={{ margin: 0 }}>
                Un séjour se gère dans Vacances :{" "}
                <Link href={trip ? `/voyages/${trip.id}` : "/voyages"}>
                  {trip ? `Ouvrir « ${trip.title} » dans Vacances` : "Ouvrir dans Vacances"}
                </Link>
              </p>
            )}
            <EventContextForm
              eventId={event.id}
              current={event.contextId}
              contexts={contexts.filter((c) => !c.archived_at).map((c) => ({ id: c.id, label: c.label }))}
              suggestions={suggestions.map((s) => ({ ...s, label: labelOf(s.contextId) }))}
            />
            <div>
              <p className="lbl tiny">Personnes</p>
              {people.length === 0 ? (
                <Empty>Personne du carnet n&apos;est invité ni relié à ce rendez-vous.</Empty>
              ) : (
                <ul className="list" style={{ gap: 4 }}>
                  {people.map((p) => (
                    <li key={p.id} className="row">
                      <Link href={`/contacts/${p.id}`}>{p.name}</Link>
                      <span className="mono tiny muted">{p.how}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </Panel>
        {participants && (
          <Panel id="participants" title="Participants" span={12} aside={<b>{participants.rows.length}</b>}>
            <EventParticipants
              eventId={event.id}
              occurrenceStart={participants.occurrenceStart.toISOString()}
              occurrenceLabel={
                (event.recurring ? "Occurrence du " : "Le ") +
                (event.allDay ? formatDayLong(localDate(participants.occurrenceStart)) : formatDateTime(participants.occurrenceStart))
              }
              occurrences={[
                ...new Map(
                  [...pastOccurrences, ...occurrences.slice(0, 3).map((o) => o.start), participants.occurrenceStart]
                    .sort((a, b) => a.getTime() - b.getTime())
                    .map((d) => [
                      d.toISOString(),
                      { start: d.toISOString(), label: event.allDay ? formatDayLong(localDate(d)) : formatDateTime(d) },
                    ]),
                ).values(),
              ]}
              past={participants.past}
              cancelled={participants.cancelled}
              video={participants.video}
              large={participants.large}
              rows={participants.rows.map((r) => ({ ...r, key: r.personId ?? r.mentionId ?? r.label }))}
              outside={participants.outside}
            />
          </Panel>
        )}
        {shoppingLists.map((list) => (
          <Panel
            key={list.id}
            id={`courses-${list.id}`}
            title={`Liste de courses : ${list.name}`}
            span={5}
            aside={<b>{list.items.length}</b>}
          >
            {list.items.length === 0 ? (
              <Empty>Rien à acheter sur cette liste.</Empty>
            ) : (
              <ul className="list" style={{ gap: 4 }}>
                {list.items.map((item, index) => (
                  <li key={index}>
                    {item.label}
                    {item.quantity && <span className="tiny muted"> · {item.quantity}</span>}
                  </li>
                ))}
              </ul>
            )}
            <div className="cluster">
              <Link className="btn primary" href={`/courses?magasin=1&liste=${list.id}`}>
                Ouvrir au magasin
              </Link>
              <Link className="btn" href={`/courses?liste=${list.id}`}>
                Modifier la liste
              </Link>
            </div>
          </Panel>
        ))}
        <Panel id="habitude" title="Habitude" span={5}>
          <EventHabitForm
            eventId={event.id}
            linked={linkedHabit ? { id: linkedHabit.habit.id, name: linkedHabit.habit.name, done: linkedHabit.state === "done" } : null}
            habits={habits.map((h) => ({ id: h.habit.id, name: h.habit.name }))}
            today={happensToday ? today : null}
          />
        </Panel>
        <Panel id="taches-liees" title="Tâches liées" span={5}>
          <div className="stack">
            {related.length === 0 ? (
              <Empty>Aucune tâche de préparation ou de suivi.</Empty>
            ) : (
              <ul className="list" style={{ gap: 8 }}>
                {related.map((l) => (
                  <li key={l.linkId} className="row">
                    <Link href={l.item.kind === "task" ? `/taches/${l.item.id}` : `/elements/${l.item.id}`}>{l.item.title}</Link>
                    <span className="mono tiny muted">{l.label}</span>
                  </li>
                ))}
              </ul>
            )}
            <LinkedTaskForm eventId={event.id} eventDate={prepDate} contextId={event.contextId} />
          </div>
        </Panel>
      </div>
    </div>
  );
}
