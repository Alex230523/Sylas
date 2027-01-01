import Link from "@/components/link";
import { LinkButton } from "@/components/hud";
import type { CSSProperties } from "react";
import { formatAgo, formatDay, formatDayLong } from "@/components/format";
import { MonthGrid } from "@/components/calendar/month-grid";
import { NewEventButton } from "@/components/calendar/new-event";
import { toWeekSegments } from "@/components/calendar/segments";
import { FlowSettings, FlowWeek } from "@/components/calendar/flow-panel";
import { WeekPlanner, type FlowBand } from "@/components/calendar/week-planner";
import { listPeople } from "@/domains/crm/people";
import { specialDaysBetween, withoutDuplicateDays, type SpecialDay } from "@/lib/special-days";
import { AGENDA_VIEWS, agendaHref, agendaRange, parseAgendaView, parseHiddenCalendars, toggleHidden } from "@/lib/agenda-view";
import { addDays, localDate, localTime, startOfLocalDay } from "@/lib/time";
import { findOverlaps, slotKey, type Slot } from "@/lib/overlaps";
import { acceptedOverlaps, flexibleEvents } from "@/domains/calendar/overlaps";
import type { OverlapView } from "@/components/calendar/overlap-list";
import { listCalendars } from "@/domains/calendar/calendars";
import { listOccurrences } from "@/domains/calendar/events";
import { flowOccurrences, listFlowBlocks, listFlowTasks } from "@/domains/calendar/flow";
import { listContexts } from "@/lib/contexts/contexts";
import { pendingChangesCount } from "@/domains/calendar/outbox";
import { listUnscheduledTasks, tasksPlannedIn } from "@/domains/tasks/tasks";
import { doneTaskSlots, listPlacedTasks } from "@/domains/calendar/placed";
import { TargetMark } from "@/components/target-mark";
import { listConnectors } from "@/connectors/store";
import { getPool } from "@/server/runtime";
import { requireOwnerPage } from "@/server/session";

export const metadata = { title: "Agenda" };

const MONTH_LABEL = new Intl.DateTimeFormat("fr-BE", { month: "long", year: "numeric", timeZone: "UTC" });

/** Les mots de la navigation, par vue : « la semaine précédente » mais « le jour précédent ». */
const PERIOD_WORDS = {
  jour: { label: "Changer de jour", previous: "Précédent", current: "Aujourd'hui", next: "Suivant" },
  semaine: { label: "Changer de semaine", previous: "Précédente", current: "Cette semaine", next: "Suivante" },
  mois: { label: "Changer de mois", previous: "Précédent", current: "Ce mois", next: "Suivant" },
} as const;

/**
 * Agenda : Apple Calendar (deux sens) et Parasport Manager, couleurs par contexte, tâches à glisser
 * dans un créneau. Trois vues (jour, 7 jours, mois) et un filtre par calendrier, portés par l'adresse.
 */
export default async function AgendaPage({
  searchParams,
}: {
  searchParams: Promise<{ semaine?: string; vue?: string; jour?: string; sans?: string }>;
}) {
  await requireOwnerPage();
  const params = await searchParams;
  const today = localDate();
  const view = parseAgendaView(params.vue);
  const range = agendaRange(view, view === "semaine" ? (params.semaine ?? params.jour) : (params.jour ?? params.semaine), today);
  const days = range.days;
  const pool = getPool();
  const [allOccurrences, calendars, tasks, connectors, pending, flowBlocks, flowTasks, contexts, people] = await Promise.all([
    listOccurrences(pool, startOfLocalDay(days[0]!), startOfLocalDay(addDays(days.at(-1)!, 1))),
    listCalendars(pool),
    listUnscheduledTasks(pool, today),
    listConnectors(pool),
    pendingChangesCount(pool),
    listFlowBlocks(pool),
    listFlowTasks(pool, days[0]!, days.at(-1)!),
    listContexts(pool),
    listPeople(pool, { birthdayWithinDays: 366, sort: "birthday" }),
  ]);
  // Filtre par calendrier : un calendrier masqué disparaît de la vue (et de ses chevauchements), rien n'est modifié.
  const shown = calendars.filter((c) => c.syncEnabled);
  const hidden = parseHiddenCalendars(
    params.sans,
    shown.map((c) => c.id),
  );
  const occurrences = hidden.length ? allOccurrences.filter((o) => !hidden.includes(o.calendarId)) : allOccurrences;
  // Jours fériés, fêtes et anniversaires du carnet (calculés, jamais écrits dans Apple Calendar).
  const computed: SpecialDay[] = [
    ...specialDaysBetween(days[0]!, days.at(-1)!),
    ...people.flatMap((p) => {
      const b = p.birthday;
      if (!b) return [];
      const date = days.find((d) => Number(d.slice(5, 7)) === b.month && Number(d.slice(8, 10)) === b.day);
      if (!date) return [];
      const age = b.year ? Number(date.slice(0, 4)) - b.year : null;
      return [{ date, label: `${p.displayName}${age ? ` (${age} ans)` : ""}`, kind: "anniversaire" as const }];
    }),
  ];
  // Un jour déjà porté par un événement « journée entière » d'Apple (jours fériés abonnés, anniversaires) ne s'affiche pas deux fois.
  const specials = withoutDuplicateDays(
    computed,
    allOccurrences.filter((o) => o.allDay && o.status !== "cancelled").map((o) => ({ date: localDate(o.start), title: o.title })),
  );
  const flows: FlowBand[] = flowOccurrences(flowBlocks, days).map((o) => ({
    ...o,
    key: `${o.blockId}-${o.date}`,
    tasks: flowTasks
      .filter((t) => t.blockId === o.blockId && t.date === o.date)
      .map((t) => ({ id: t.id, title: t.title, estimateMinutes: t.estimateMinutes, done: t.status === "done" })),
  }));
  const eventIds = [...new Set(occurrences.map((o) => o.eventId))];
  const [plannedTasks, doneTasks, placed] = await Promise.all([
    tasksPlannedIn(pool, eventIds),
    doneTaskSlots(pool, eventIds),
    listPlacedTasks(pool, today),
  ]);
  // Une tâche et un rendez-vous peuvent se chevaucher (un appel pendant la salle), deux tâches aussi : le créneau
  // d'une tâche ne compte jamais dans les chevauchements à trancher (demande d'Alex du 29/12/2026).
  const isTaskSlot = (o: { eventId: string; recurring: boolean }) =>
    !o.recurring && (plannedTasks.has(o.eventId) || doneTasks.has(o.eventId));
  // Plan unique 15 : les chevauchements de la semaine, ceux qu'Alex a gardés, et les activités flexibles.
  const flexible = await flexibleEvents(
    pool,
    occurrences.map((o) => o.eventId),
  );
  const slots: (Slot & { date: string })[] = occurrences
    .filter((o) => !isTaskSlot(o))
    .map((o) => ({
      kind: "event",
      id: o.eventId,
      title: o.title,
      start: o.start,
      end: o.end,
      flexible: flexible.has(o.eventId),
      cancelled: o.status === "cancelled",
      allDay: o.allDay,
      date: localDate(o.start),
    }));
  const accepted = await acceptedOverlaps(pool, slots.map(slotKey));
  const overlaps: OverlapView[] = findOverlaps(slots, accepted).map((o) => {
    const side = (s: Slot) => ({ title: s.title, time: `${localTime(s.start)}–${localTime(s.end)}`, slot: slotKey(s), eventId: s.id });
    return { key: o.key, date: localDate(o.b.start), accepted: o.accepted, flexible: o.flexible, a: side(o.a), b: side(o.b) };
  });
  const carnet = tasks.map((t) => ({
    id: t.id,
    title: t.title,
    contextLabel: t.contextLabel,
    contextColor: t.contextColor,
    estimateMinutes: t.estimateMinutes,
    dueOn: t.dueOn,
  }));
  const writable = calendars.filter((c) => c.writable && c.syncEnabled);
  // Apple Calendar d'abord (le compte d'origine), sinon le premier agenda Google (lot 20).
  const icloud = connectors.find((c) => c.kind === "icloud-caldav") ?? connectors.find((c) => c.kind === "google-caldav");

  const words = PERIOD_WORDS[view];
  const monthName = MONTH_LABEL.format(new Date(`${range.anchor}T12:00:00Z`));
  const monthLabel = monthName.charAt(0).toUpperCase() + monthName.slice(1);
  const period =
    view === "jour"
      ? formatDayLong(days[0]!)
      : view === "mois"
        ? monthLabel
        : `Semaine du ${formatDay(days[0]!)} au ${formatDay(days[6]!)}`;
  // Le jour qu'on garde en changeant de vue.
  const focusDay = days.includes(today) ? today : view === "mois" ? range.anchor : days[0]!;

  return (
    <div className="stack">
      <div className="row" style={{ alignItems: "flex-end", flexWrap: "wrap" }}>
        <div>
          <h1 className="page-title">Agenda</h1>
          <p className="page-intro" style={{ marginBottom: 0 }}>
            {period} ·{" "}
            {icloud ? (
              <>
                {icloud.kind === "google-caldav" ? "Google Agenda" : "Apple Calendar"} synchronisé {formatAgo(icloud.last_success_at)}
                {pending.pending > 0 && ` · ${pending.pending} changement(s) en cours d'envoi`}
                {pending.failed > 0 && (
                  <>
                    {" "}
                    · <Link href="/reglages/agenda">{pending.failed} envoi(s) en échec</Link>
                  </>
                )}
                .
              </>
            ) : (
              <>
                <Link href="/reglages/agenda">Connecte Apple Calendar ou Google Agenda</Link> pour voir et modifier tes calendriers.
              </>
            )}
          </p>
        </div>
        <div className="cluster">
          <LinkButton href="/reglages/agenda" icon="settings">
            Réglages
          </LinkButton>
          {writable.length > 0 && (
            <NewEventButton
              calendars={writable.map((c) => ({ id: c.id, label: c.displayName }))}
              defaultDate={days.includes(today) ? today : view === "mois" ? range.anchor : days[0]!}
            />
          )}
          <nav className="cluster agenda-views" aria-label="Vue de l'agenda">
            {AGENDA_VIEWS.map((v) => (
              <Link
                key={v.id}
                className="btn small"
                // On garde le jour regardé en changeant de vue ; depuis un mois, son premier jour (ou aujourd'hui s'il y est).
                href={agendaHref(
                  v.id,
                  v.id === view ? (range.isCurrent ? null : range.anchor) : focusDay === today ? null : focusDay,
                  hidden,
                )}
                aria-current={v.id === view ? "true" : undefined}
              >
                {v.label}
              </Link>
            ))}
          </nav>
          <nav className="cluster" aria-label={words.label}>
            <LinkButton href={agendaHref(view, range.previous, hidden)} icon="back">
              {words.previous}
            </LinkButton>
            <Link className="btn small" href={agendaHref(view, null, hidden)} aria-current={range.isCurrent ? "page" : undefined}>
              {words.current}
            </Link>
            <LinkButton href={agendaHref(view, range.next, hidden)} icon="next">
              {words.next}
            </LinkButton>
          </nav>
        </div>
      </div>

      {shown.length > 1 && (
        <nav className="cal-filters" aria-label="Calendriers affichés">
          {shown.map((c) => {
            const off = hidden.includes(c.id);
            return (
              <Link
                key={c.id}
                className="chip"
                data-color=""
                data-off={off || undefined}
                href={agendaHref(view, range.isCurrent ? null : range.anchor, toggleHidden(hidden, c.id))}
                aria-current={off ? undefined : "true"}
                style={{ "--chip": c.contextColor ?? c.remoteColor ?? undefined } as CSSProperties}
                // Le lien remplace la page sans remonter en haut : on coche plusieurs calendriers d'affilée.
                scroll={false}
              >
                {c.displayName}
                <span className="sr">{off ? " (masqué, afficher)" : " (affiché, masquer)"}</span>
              </Link>
            );
          })}
          {hidden.length > 0 && (
            <LinkButton href={agendaHref(view, range.isCurrent ? null : range.anchor)} scroll={false}>
              Tout afficher
            </LinkButton>
          )}
        </nav>
      )}

      <TargetMark key={`${view}-${days[0]}`} />
      {view === "mois" ? (
        <MonthGrid
          days={days}
          month={range.anchor.slice(0, 7)}
          today={today}
          label={monthLabel}
          segments={toWeekSegments(occurrences, days, plannedTasks, flexible, doneTasks)}
          specials={specials}
          dayHref={(day) => agendaHref("jour", day === today ? null : day, hidden)}
        />
      ) : (
        <WeekPlanner
          // Une clé par période : `TargetMark` relit l'ancre (#tache-…) à chaque changement de jour ou de semaine.
          key={`${view}-${days[0]}`}
          days={days}
          today={today}
          segments={toWeekSegments(occurrences, days, plannedTasks, flexible, doneTasks)}
          overlaps={overlaps}
          specials={specials}
          flows={flows}
          tasks={carnet}
          placed={placed}
          canPlan={writable.length > 0}
          calendars={writable.map((c) => ({ id: c.id, label: c.displayName }))}
        />
      )}

      {/* Les périodes de flow se règlent et se remplissent à la semaine ou au jour : la vue Mois reste une vue d'ensemble. */}
      {view !== "mois" && (
        <section className="panel" aria-labelledby="t-flow">
          <h2 id="t-flow" className="lbl">
            <span>Périodes de flow</span>
          </h2>
          <p className="tiny muted" style={{ marginTop: 0 }}>
            Des blocs de travail concentré, gardés dans SYLAS (pas dans Apple Calendar). Glisse une tâche du carnet dedans, ou range-la ici.
          </p>
          {flowBlocks.length > 0 && <FlowWeek bands={flows} tasks={carnet} today={today} />}
          <FlowSettings
            blocks={flowBlocks.map((b) => ({
              id: b.id,
              label: b.label,
              weekdays: b.weekdays,
              startTime: b.startTime,
              endTime: b.endTime,
              contextId: b.contextId,
              autoFill: b.autoFill,
            }))}
            contexts={contexts.map((c) => ({ id: c.id, label: c.label }))}
          />
        </section>
      )}
    </div>
  );
}
