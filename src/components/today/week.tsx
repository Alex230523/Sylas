import Link from "next/link";
import type { CSSProperties } from "react";
import { Panel } from "../hud";
import { formatDay, formatMinutes } from "../format";
import { localTime } from "@/lib/time";
import type { ConflictSuggestion, WeekDay } from "@/lib/today";

/**
 * La semaine en pleine largeur (lot 14B) : rendez-vous et échéances par jour,
 * avec ce qui demande de l'attention écrit en toutes lettres — un conflit,
 * une journée chargée. Les couleurs sont celles des casquettes, avec leur
 * légende ; le texte dit toujours la même chose, pour qui ne distingue pas
 * les couleurs. Un conflit à venir vient avec une proposition (maquette du
 * 15 décembre) : SYLAS ne déplace rien, il montre le jour libre et l'agenda.
 */
/** Une colonne reste lisible : au-delà, un lien « + N autres » mène à l'agenda du jour. */
const MAX_EVENTS = 6;
const MAX_DEADLINES = 3;
const shown = (d: WeekDay) => Math.min(d.events.length, MAX_EVENTS) + Math.min(d.deadlines.length, MAX_DEADLINES);

export function WeekPanel({
  week,
  today,
  hats,
  suggestion,
}: {
  week: WeekDay[];
  today: string;
  hats: { id: string; label: string; color: string }[];
  suggestion: ConflictSuggestion | null;
}) {
  const conflicts = week.reduce((n, d) => n + d.conflicts.length, 0);
  // La légende ne nomme que les casquettes présentes cette semaine.
  const present = new Set(week.flatMap((d) => [...d.events.map((e) => e.contextId), ...d.deadlines.map((t) => t.contextId)]));
  const legend = hats.filter((h) => present.has(h.id));
  const loaded = week.filter((d) => d.loaded).length;
  return (
    <Panel
      id="semaine"
      title="La semaine"
      span={12}
      aside={
        // Un lien au milieu d'un texte se distingue autrement que par sa couleur (axe, téléphone : plan unique 08).
        <span className="inline-links">
          {conflicts > 0 && `${conflicts} conflit${conflicts > 1 ? "s" : ""} · `}
          {loaded > 0 && `${loaded} journée${loaded > 1 ? "s" : ""} chargée${loaded > 1 ? "s" : ""} · `}
          <Link href="/agenda">Ouvrir l&apos;agenda</Link>
        </span>
      }
    >
      {legend.length > 0 && (
        <ul className="week-legend" aria-label="Couleurs des casquettes">
          {legend.map((h) => (
            <li key={h.id}>
              <span className="week-legend-dot" style={{ background: h.color }} aria-hidden="true" />
              {h.label}
            </li>
          ))}
        </ul>
      )}
      <div className="table-wrap">
        <ol className="week-grid">
          {week.map((d) => (
            <li key={d.day} data-today={d.day === today || undefined} data-loaded={d.loaded || undefined}>
              <p className="week-day">
                <span>
                  {formatDay(d.day)} {d.day === today && <span className="week-today">Aujourd&apos;hui</span>}
                </span>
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
                    {e.vacationHref && (
                      <>
                        {" "}
                        <Link className="tiny" href={e.vacationHref}>
                          Ouvrir dans Vacances<span className="sr"> : {e.title}</span>
                        </Link>
                      </>
                    )}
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
      {suggestion && (
        <p className="week-suggestion">
          <span>
            <b>SYLAS propose</b> : {formatDay(suggestion.day)}, « {suggestion.first} » et « {suggestion.second} » se chevauchent.
            {suggestion.freeDay
              ? ` ${capitalize(formatDay(suggestion.freeDay))} est presque libre : y déplacer « ${suggestion.second} » ?`
              : ""}
          </span>
          <Link className="btn small" href={`/agenda?semaine=${suggestion.day}`}>
            Arranger dans l&apos;agenda
          </Link>
        </p>
      )}
    </Panel>
  );
}

const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
