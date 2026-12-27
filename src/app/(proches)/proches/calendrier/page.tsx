import Link from "@/components/link";
import { formatDayLong, formatTime } from "@/components/format";
import { Empty } from "@/components/hud";
import { listSharedOccurrences, type SharedOccurrence } from "@/domains/calendar/shared-calendar";
import { addDays, localDate, startOfLocalDay } from "@/lib/time";
import { withMemberScope } from "@/lib/db/member-scope";
import { getPool } from "@/server/runtime";
import { requireMemberSpace } from "@/server/session";

export const metadata = { title: "Calendrier" };

const WEEKS = 8;

/**
 * Espace « Calendrier » d'un proche (lot 16) : les événements communs des
 * huit semaines à venir, jour par jour, en lecture seule.
 */
export default async function SharedCalendarPage() {
  const { session } = await requireMemberSpace("calendrier");
  const today = localDate();
  const occurrences = await withMemberScope(getPool(), session.userId, (db) =>
    listSharedOccurrences(db, startOfLocalDay(today), startOfLocalDay(addDays(today, WEEKS * 7))),
  );
  const days = new Map<string, SharedOccurrence[]>();
  for (const o of occurrences) {
    // Un événement commencé avant aujourd'hui (plusieurs jours) s'affiche aujourd'hui.
    const day = o.day < today ? today : o.day;
    days.set(day, [...(days.get(day) ?? []), o]);
  }

  return (
    <div className="stack">
      <div>
        <p className="tiny">
          <Link href="/proches">← Mes espaces</Link>
        </p>
        <h1 className="page-title">Calendrier</h1>
        <p className="page-intro">Les événements communs des {WEEKS} prochaines semaines.</p>
      </div>
      {days.size === 0 ? (
        <section className="panel">
          <Empty>Rien de prévu pour l&apos;instant.</Empty>
        </section>
      ) : (
        [...days].map(([day, list]) => (
          <section key={day} className="panel" aria-labelledby={`jour-${day}`}>
            <h2 id={`jour-${day}`} className="lbl">
              <span>{day === today ? `Aujourd'hui · ${formatDayLong(day)}` : formatDayLong(day)}</span>
            </h2>
            <ul className="list">
              {list.map((o) => (
                <li key={`${o.start.toISOString()}-${o.title}`} className="row">
                  <span>
                    <strong>{o.title}</strong>
                    {o.location && <span className="tiny soft"> · {o.location}</span>}
                  </span>
                  <span className="tiny mono muted">
                    {o.allDay ? "Toute la journée" : `${formatTime(o.start)} – ${formatTime(o.end)}`} · {o.calendarName}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        ))
      )}
    </div>
  );
}
