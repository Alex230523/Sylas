import Link from "next/link";
import { formatAgo, formatDay } from "@/components/format";
import { EventCreateForm } from "@/components/calendar/event-form";
import { toWeekSegments } from "@/components/calendar/segments";
import { FlowSettings, FlowWeek } from "@/components/calendar/flow-panel";
import { WeekPlanner, type FlowBand } from "@/components/calendar/week-planner";
import { listPeople } from "@/domains/crm/people";
import { specialDaysBetween, withoutDuplicateDays, type SpecialDay } from "@/lib/special-days";
import { addDays, isLocalDate, localDate, startOfLocalDay, startOfWeek } from "@/lib/time";
import { listCalendars } from "@/domains/calendar/calendars";
import { listOccurrences } from "@/domains/calendar/events";
import { flowOccurrences, listFlowBlocks, listFlowTasks } from "@/domains/calendar/flow";
import { listContexts } from "@/lib/contexts/contexts";
import { pendingChangesCount } from "@/domains/calendar/outbox";
import { listUnscheduledTasks, tasksPlannedIn } from "@/domains/tasks/tasks";
import { listConnectors } from "@/connectors/store";
import { getPool } from "@/server/runtime";
import { requireOwnerPage } from "@/server/session";

export const metadata = { title: "Agenda" };

/**
 * Agenda de la semaine : Apple Calendar (deux sens) et Parasport Manager,
 * couleurs par contexte, tâches à glisser dans un créneau.
 */
export default async function AgendaPage({ searchParams }: { searchParams: Promise<{ semaine?: string }> }) {
  await requireOwnerPage();
  const { semaine } = await searchParams;
  const today = localDate();
  const monday = startOfWeek(semaine && isLocalDate(semaine) ? semaine : today);
  const days = Array.from({ length: 7 }, (_, i) => addDays(monday, i));
  const pool = getPool();
  const [occurrences, calendars, tasks, connectors, pending, flowBlocks, flowTasks, contexts, people] = await Promise.all([
    listOccurrences(pool, startOfLocalDay(monday), startOfLocalDay(addDays(monday, 7))),
    listCalendars(pool),
    listUnscheduledTasks(pool, today),
    listConnectors(pool),
    pendingChangesCount(pool),
    listFlowBlocks(pool),
    listFlowTasks(pool, days[0]!, days[6]!),
    listContexts(pool),
    listPeople(pool, { birthdayWithinDays: 366, sort: "birthday" }),
  ]);
  // Jours fériés, fêtes et anniversaires du carnet (calculés, jamais écrits dans Apple Calendar).
  const computed: SpecialDay[] = [
    ...specialDaysBetween(days[0]!, days[6]!),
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
    occurrences.filter((o) => o.allDay && o.status !== "cancelled").map((o) => ({ date: localDate(o.start), title: o.title })),
  );
  const flows: FlowBand[] = flowOccurrences(flowBlocks, days).map((o) => ({
    ...o,
    key: `${o.blockId}-${o.date}`,
    tasks: flowTasks
      .filter((t) => t.blockId === o.blockId && t.date === o.date)
      .map((t) => ({ id: t.id, title: t.title, estimateMinutes: t.estimateMinutes, done: t.status === "done" })),
  }));
  const plannedTasks = await tasksPlannedIn(pool, [...new Set(occurrences.map((o) => o.eventId))]);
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

  return (
    <div className="stack">
      <div className="row" style={{ alignItems: "flex-end", flexWrap: "wrap" }}>
        <div>
          <h1 className="page-title">Agenda</h1>
          <p className="page-intro" style={{ marginBottom: 0 }}>
            Semaine du {formatDay(days[0]!)} au {formatDay(days[6]!)} ·{" "}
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
        <nav className="cluster" aria-label="Changer de semaine">
          <Link className="btn small" href={`/agenda?semaine=${addDays(monday, -7)}`}>
            ← Précédente
          </Link>
          <Link className="btn small" href="/agenda" aria-current={monday === startOfWeek(today) ? "page" : undefined}>
            Cette semaine
          </Link>
          <Link className="btn small" href={`/agenda?semaine=${addDays(monday, 7)}`}>
            Suivante →
          </Link>
        </nav>
      </div>

      <WeekPlanner
        days={days}
        today={today}
        segments={toWeekSegments(occurrences, days, plannedTasks)}
        specials={specials}
        flows={flows}
        tasks={carnet}
        canPlan={writable.length > 0}
      />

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

      {writable.length > 0 && (
        <details className="panel">
          <summary className="lbl" style={{ cursor: "pointer", marginBottom: 0, minHeight: 44, alignItems: "center" }}>
            <span>Nouvel événement</span>
          </summary>
          <div style={{ marginTop: 14 }}>
            <EventCreateForm
              calendars={writable.map((c) => ({ id: c.id, label: c.displayName }))}
              defaultDate={days.includes(today) ? today : days[0]!}
            />
          </div>
        </details>
      )}
    </div>
  );
}
