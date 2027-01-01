import Link from "@/components/link";
import type { CSSProperties } from "react";
import { Panel } from "../hud";
import { formatDay, formatMinutes } from "../format";
import { localTime } from "@/lib/time";
import type { ConflictSuggestion, WeekDay } from "@/lib/today";
import { WeekSuggestion } from "./week-suggestion";

/**
 * La semaine en pleine largeur (lot 14B) : rendez-vous et échéances par jour,
 * avec ce qui demande de l'attention écrit en toutes lettres — un conflit,
 * une journée chargée. Les couleurs sont celles des casquettes, avec leur
 * légende ; le texte dit toujours la même chose, pour qui ne distingue pas
 * les couleurs. Un conflit à venir vient avec une proposition (maquette du
 * 15 décembre) : un créneau précis, montré en pointillés dans sa colonne, et
 * « Déplacer » ou « Laisser » (plan unique 16). SYLAS ne déplace rien seul.
 */
/** Une colonne reste lisible : au-delà, un lien « + N autres » mène à l'agenda du jour. */
const MAX_EVENTS = 6;
const MAX_DEADLINES = 3;
/** Les rendez-vous en conflit sont déjà encadrés : trois étiquettes suffisent, le reste se compte. */
const MAX_FLAGS = 3;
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
  const move = suggestion?.move ?? null;
  // L'aperçu du créneau proposé, à sa place dans la journée et en pointillés : rien n'est encore déplacé.
  const previewAt = (d: WeekDay, visible: WeekDay["events"]) =>
    move?.date !== d.day ? -2 : visible.findIndex((e) => !e.allDay && e.start.toISOString() > move.start);
  const preview = (d: WeekDay) =>
    move?.date === d.day && (
      <li key="apercu" className="week-preview" data-preview>
        <span className="week-time">
          Proposé · {move.startTime} – {move.endTime}
        </span>
        {move.title}
      </li>
    );
  return (
    <Panel
      id="semaine"
      title="Les 7 prochains jours"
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
      <div className="table-wrap" tabIndex={0} role="group" aria-label="Tableau : Ma semaine">
        <ol className="week-grid">
          {week.map((d) => (
            <li key={d.day} data-day={d.day} data-today={d.day === today || undefined} data-loaded={d.loaded || undefined}>
              <p className="week-day">
                <span>
                  {formatDay(d.day)} {d.day === today && <span className="week-today">Aujourd&apos;hui</span>}
                </span>
                {d.busyMinutes > 0 && <span className="tiny soft">{formatMinutes(d.busyMinutes)}</span>}
              </p>
              {d.loaded && <p className="week-flag">Journée chargée</p>}
              {d.conflicts.slice(0, MAX_FLAGS).map(([a, b], i) => (
                <p key={`${i}-${a}-${b}`} className="week-flag" data-tone="critical">
                  Conflit : {a} / {b}
                </p>
              ))}
              {d.conflicts.length > MAX_FLAGS && (
                <p className="week-flag" data-tone="critical">
                  {d.conflicts.length - MAX_FLAGS === 1 ? "+ 1 autre conflit" : `+ ${d.conflicts.length - MAX_FLAGS} autres conflits`}
                </p>
              )}
              <ul>
                {/* Les échéances d'abord, sur fond ambré : elles ne se confondent pas avec un rendez-vous (maquette). */}
                {d.deadlines.slice(0, MAX_DEADLINES).map((t) => (
                  <li key={t.id} className="week-deadline">
                    <span className="week-time">Échéance</span> <Link href={`/taches/${t.id}`}>{t.title}</Link>
                  </li>
                ))}
                {d.events.slice(0, MAX_EVENTS).map((e, i, visible) => {
                  const conflict = d.conflictIds.includes(e.id);
                  return [
                    i === previewAt(d, visible) && preview(d),
                    <li
                      key={e.id}
                      data-hat={e.contextId ?? ""}
                      data-cancelled={e.cancelled || undefined}
                      data-conflict={conflict || undefined}
                      style={e.contextColor ? ({ "--chip": e.contextColor } as CSSProperties) : undefined}
                    >
                      <span className="week-time">
                        {e.allDay ? "Journée" : localTime(e.start)}
                        {conflict && " · conflit"}
                      </span>
                      {e.cancelled ? <s>{e.title}</s> : e.title}
                      {e.vacationHref && (
                        <>
                          {" "}
                          <Link className="tiny" href={e.vacationHref}>
                            Ouvrir dans Vacances<span className="sr"> : {e.title}</span>
                          </Link>
                        </>
                      )}
                    </li>,
                  ];
                })}
                {previewAt(d, d.events.slice(0, MAX_EVENTS)) === -1 && preview(d)}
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
      <WeekSuggestion suggestion={suggestion} />
    </Panel>
  );
}
