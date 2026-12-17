import Link from "next/link";
import { formatAgo, formatDay } from "@/components/format";
import { EventCreateForm } from "@/components/calendar/event-form";
import { toWeekSegments } from "@/components/calendar/segments";
import { WeekPlanner } from "@/components/calendar/week-planner";
import { addDays, isLocalDate, localDate, startOfLocalDay, startOfWeek } from "@/lib/time";
import { listCalendars } from "@/domains/calendar/calendars";
import { listOccurrences } from "@/domains/calendar/events";
import { pendingChangesCount } from "@/domains/calendar/outbox";
import { listUnscheduledTasks } from "@/domains/tasks/tasks";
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
  const [occurrences, calendars, tasks, connectors, pending] = await Promise.all([
    listOccurrences(pool, startOfLocalDay(monday), startOfLocalDay(addDays(monday, 7))),
    listCalendars(pool),
    listUnscheduledTasks(pool, today),
    listConnectors(pool),
    pendingChangesCount(pool),
  ]);
  const writable = calendars.filter((c) => c.writable && c.syncEnabled);
  const icloud = connectors.find((c) => c.kind === "icloud-caldav");

  return (
    <div className="stack">
      <div className="row" style={{ alignItems: "flex-end", flexWrap: "wrap" }}>
        <div>
          <h1 className="page-title">Agenda</h1>
          <p className="page-intro" style={{ marginBottom: 0 }}>
            Semaine du {formatDay(days[0]!)} au {formatDay(days[6]!)} ·{" "}
            {icloud ? (
              <>
                Apple Calendar synchronisé {formatAgo(icloud.last_success_at)}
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
                <Link href="/reglages/agenda">Connecte Apple Calendar</Link> pour voir et modifier tes calendriers.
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
        segments={toWeekSegments(occurrences, days)}
        tasks={tasks.map((t) => ({
          id: t.id,
          title: t.title,
          contextLabel: t.contextLabel,
          contextColor: t.contextColor,
          estimateMinutes: t.estimateMinutes,
          dueOn: t.dueOn,
        }))}
        canPlan={writable.length > 0}
      />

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
