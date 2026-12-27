import Link from "@/components/link";
import type { CSSProperties } from "react";
import { formatDayLong } from "@/components/format";
import { SPECIAL_DAY_LABELS, type SpecialDay } from "@/lib/special-days";
import type { WeekSegment } from "./week-planner";

/** Au-delà, la case renvoie vers la vue Jour : une case de mois reste lisible d'un coup d'œil. */
const MAX_PER_DAY = 3;
const WEEKDAYS = ["lun.", "mar.", "mer.", "jeu.", "ven.", "sam.", "dim."];

function startLabel(minutes: number): string {
  return `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
}

/**
 * Vue Mois de l'agenda : une case par jour, les premiers rendez-vous de chaque jour, et le reste
 * derrière le numéro du jour (vue Jour). Lecture seule : on trace et on déplace dans les vues Jour et 7 jours.
 */
export function MonthGrid({
  days,
  month,
  today,
  label,
  segments,
  specials,
  dayHref,
}: {
  days: string[];
  /** « AAAA-MM » du mois affiché : les jours des mois voisins sont estompés. */
  month: string;
  today: string;
  label: string;
  segments: WeekSegment[];
  specials: SpecialDay[];
  dayHref: (day: string) => string;
}) {
  return (
    <section className="month" aria-label={`Mois de ${label}`}>
      <div className="month-head" aria-hidden="true">
        {WEEKDAYS.map((d) => (
          <span key={d}>{d}</span>
        ))}
      </div>
      <ol className="month-grid">
        {days.map((day) => {
          const events = segments
            .filter((s) => s.date === day)
            .sort((a, b) => Number(b.allDay) - Number(a.allDay) || a.startMinutes - b.startMinutes);
          const daySpecials = specials.filter((d) => d.date === day);
          const more = events.length - MAX_PER_DAY;
          const count = events.length === 0 ? "aucun rendez-vous" : events.length === 1 ? "1 rendez-vous" : `${events.length} rendez-vous`;
          return (
            <li key={day} data-out={!day.startsWith(month) || undefined} data-today={day === today || undefined}>
              <Link className="month-day" href={dayHref(day)} aria-current={day === today ? "date" : undefined}>
                <span aria-hidden="true">{Number(day.slice(8, 10))}</span>
                <span className="sr">
                  {formatDayLong(day)}, {count}
                </span>
                {/* Sur téléphone, la case ne montre que le nombre : le détail est dans la vue Jour. */}
                {events.length > 0 && (
                  <span className="month-count" aria-hidden="true">
                    {events.length}
                  </span>
                )}
              </Link>
              {daySpecials.length > 0 && (
                <ul className="special-days">
                  {daySpecials.map((d) => (
                    <li key={`${d.kind}-${d.label}`} className="special-day" data-kind={d.kind}>
                      {d.kind === "anniversaire" ? (
                        <>Anniversaire · {d.label}</>
                      ) : (
                        <>
                          <span className="sr">{SPECIAL_DAY_LABELS[d.kind]} : </span>
                          {d.label}
                        </>
                      )}
                    </li>
                  ))}
                </ul>
              )}
              {events.length > 0 && (
                <ul className="month-events">
                  {events.slice(0, MAX_PER_DAY).map((s) => (
                    <li key={s.key}>
                      <Link
                        href={s.href}
                        className="month-event"
                        data-cancelled={s.cancelled || undefined}
                        style={{ "--chip": s.contextColor ?? undefined } as CSSProperties}
                      >
                        {!s.allDay && <span className="mono">{startLabel(s.startMinutes)}</span>}
                        <span className="month-event-title">{s.title}</span>
                        <span className="sr">
                          , {s.calendarName}
                          {s.cancelled && " (annulé)"}
                        </span>
                      </Link>
                    </li>
                  ))}
                  {more > 0 && (
                    <li>
                      <Link className="month-more" href={dayHref(day)}>
                        + {more} autre{more > 1 ? "s" : ""}
                        <span className="sr"> le {formatDayLong(day)}</span>
                      </Link>
                    </li>
                  )}
                </ul>
              )}
            </li>
          );
        })}
      </ol>
    </section>
  );
}
