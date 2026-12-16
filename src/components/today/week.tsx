import Link from "next/link";
import type { CSSProperties } from "react";
import { Panel } from "../hud";
import { formatDay, formatMinutes } from "../format";
import { localTime } from "@/lib/time";
import type { WeekDay } from "@/lib/today";

/**
 * La semaine en pleine largeur (lot 14B) : rendez-vous et échéances par jour,
 * avec ce qui demande de l'attention écrit en toutes lettres — un conflit,
 * une journée chargée. Les couleurs sont celles des casquettes ; le texte
 * dit toujours la même chose, pour qui ne distingue pas les couleurs.
 */
/** Une colonne reste lisible : au-delà, un lien « + N autres » mène à l'agenda du jour. */
const MAX_EVENTS = 6;
const MAX_DEADLINES = 3;
const shown = (d: WeekDay) => Math.min(d.events.length, MAX_EVENTS) + Math.min(d.deadlines.length, MAX_DEADLINES);

export function WeekPanel({ week, today }: { week: WeekDay[]; today: string }) {
  const conflicts = week.reduce((n, d) => n + d.conflicts.length, 0);
  const loaded = week.filter((d) => d.loaded).length;
  return (
    <Panel
      id="semaine"
      title="La semaine"
      span={12}
      aside={
        <span>
          {conflicts > 0 && `${conflicts} conflit${conflicts > 1 ? "s" : ""} · `}
          {loaded > 0 && `${loaded} journée${loaded > 1 ? "s" : ""} chargée${loaded > 1 ? "s" : ""} · `}
          <Link href="/agenda">Ouvrir l&apos;agenda</Link>
        </span>
      }
    >
      <div className="table-wrap">
        <ol className="week-grid">
          {week.map((d) => (
            <li key={d.day} data-today={d.day === today || undefined} data-loaded={d.loaded || undefined}>
              <p className="week-day">
                <span>{formatDay(d.day)}</span>
                {d.busyMinutes > 0 && <span className="tiny soft">{formatMinutes(d.busyMinutes)}</span>}
              </p>
              {d.loaded && <p className="week-flag">Journée chargée</p>}
              {d.conflicts.map(([a, b]) => (
                <p key={`${a}-${b}`} className="week-flag" data-tone="critical">
                  Conflit : {a} / {b}
                </p>
              ))}
              <ul>
                {d.events.slice(0, MAX_EVENTS).map((e) => (
                  <li
                    key={e.id}
                    data-hat={e.contextId ?? ""}
                    data-cancelled={e.cancelled || undefined}
                    style={e.contextColor ? ({ "--chip": e.contextColor } as CSSProperties) : undefined}
                  >
                    <span className="mono tiny">{e.allDay ? "Journée" : localTime(e.start)}</span>{" "}
                    {e.cancelled ? <s>{e.title}</s> : e.title}
                  </li>
                ))}
                {d.deadlines.slice(0, MAX_DEADLINES).map((t) => (
                  <li
                    key={t.id}
                    className="week-deadline"
                    data-hat={t.contextId ?? ""}
                    style={t.contextColor ? ({ "--chip": t.contextColor } as CSSProperties) : undefined}
                  >
                    <span className="tiny">Échéance</span> <Link href={`/taches/${t.id}`}>{t.title}</Link>
                  </li>
                ))}
              </ul>
              {d.events.length + d.deadlines.length > shown(d) && (
                <p className="tiny">
                  <Link href={`/agenda?semaine=${d.day}`}>+ {d.events.length + d.deadlines.length - shown(d)} autres</Link>
                </p>
              )}
              {d.events.length === 0 && d.deadlines.length === 0 && <p className="tiny muted">Libre</p>}
            </li>
          ))}
        </ol>
      </div>
    </Panel>
  );
}
