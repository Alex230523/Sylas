import { LinkButton } from "@/components/hud";
import Link from "@/components/link";
import { formatDay, formatMinutes, formatTime } from "@/components/format";
import { dayLabel } from "@/domains/sport/coach";
import { plannedIsDue } from "@/domains/sport/planning";
import { PLAN_SECTIONS } from "@/domains/sport/running";
import { ENTRY_STATE_LABELS } from "@/domains/sport/week-plan";
import type { PlannedSheet as PlannedSheetData } from "@/domains/sport/week-plan-store";
import { localDate } from "@/lib/time";
import { ShiftButtons } from "./plan-shift";
import { PlannedSessionActions } from "./planned-actions";

const STATE = { upcoming: "prévue", missed: "manquée", cancelled: "annulée" } as const;

/**
 * Fenêtre d'une séance prévue (refonte du 30/12/2026) : son rendez-vous de l'agenda, ce qui est au
 * programme, ce qui l'entoure ce jour-là, et les gestes — la décaler, la marquer faite, l'annuler.
 */
export function PlannedSheet({ data, titleId, inWindow }: { data: PlannedSheetData; titleId: string; inWindow: boolean }) {
  const { session: s, event, minutes, program, sameDay, last, freeDays } = data;
  const day = localDate(s.start);
  const live = s.state !== "cancelled" && event !== null;
  const facts: [string, string, string?][] = [
    ["Rendez-vous", `${dayLabel(day)}, ${formatTime(s.start)}`, event ? `calendrier « ${event.calendarName} »` : undefined],
    ["Durée prévue", minutes ? formatMinutes(minutes) : "—", s.end ? `jusqu'à ${formatTime(s.end)}` : undefined],
  ];
  if (event?.location) facts.push(["Lieu", event.location]);
  if (last) facts.push(["Dernière fois", formatDay(last.day), last.minutes ? formatMinutes(last.minutes) : undefined]);
  return (
    <div className="stack workout-sheet">
      <div>
        <p className="lbl">
          <span>
            {PLAN_SECTIONS[s.section]} · {STATE[s.state]}
            {s.seriesId ? " · chaque semaine" : ""}
          </span>
        </p>
        <h1 id={titleId} className="page-title" style={{ fontSize: 28 }}>
          {s.name}
        </h1>
      </div>

      {!live && (
        <p className="alert" data-tone="warning">
          Son rendez-vous a été supprimé de l&apos;agenda : cette séance prévue est annulée.
        </p>
      )}

      <dl className="workout-sheet-facts">
        {facts.map(([label, value, sub]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>
              <b>{value}</b>
              {sub && <span className="tiny muted"> {sub}</span>}
            </dd>
          </div>
        ))}
      </dl>

      {program.length > 0 && (
        <div>
          <h2 className="lbl">
            <span>Au programme</span>
            <span className="tiny">
              {program.length}{" "}
              {s.section === "course" ? `bloc${program.length > 1 ? "s" : ""}` : `exercice${program.length > 1 ? "s" : ""}`}
            </span>
          </h2>
          <ul className="list">
            {program.map((p, i) => (
              <li key={i} className="row" style={{ flexWrap: "wrap", gap: 8 }}>
                <span>{p.name}</span>
                {p.detail && <span className="mono tiny">{p.detail}</span>}
              </li>
            ))}
          </ul>
        </div>
      )}

      <div>
        <h2 className="lbl">
          <span>Autour de la séance</span>
        </h2>
        {sameDay.length === 0 ? (
          <p className="tiny soft" style={{ margin: 0 }}>
            Rien d&apos;autre ce jour-là.
          </p>
        ) : (
          <ul className="list" aria-label="Autres séances du même jour">
            {sameDay.map((e) => (
              <li key={e.id}>
                {e.time} · <b>{e.name}</b>{" "}
                <span className="tiny muted">
                  {PLAN_SECTIONS[e.section]} · {ENTRY_STATE_LABELS[e.state]}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>

      {live && (
        <div className="stack" style={{ gap: 8 }}>
          <h2 className="lbl">
            <span>Décaler</span>
            <span className="tiny">même heure, le rendez-vous suit</span>
          </h2>
          {freeDays.length === 0 ? (
            <p className="tiny soft" style={{ margin: 0 }}>
              Aucun jour libre dans les sept prochains jours. Pour une autre date, déplace le rendez-vous dans l&apos;agenda.
            </p>
          ) : (
            <ShiftButtons
              id={s.workoutId}
              name={s.name}
              days={freeDays.slice(0, 4).map((d) => ({ date: d, label: dayLabel(d) }))}
              closeAfter={inWindow}
            />
          )}
        </div>
      )}

      <PlannedSessionActions id={s.workoutId} label={s.name} canComplete={live && plannedIsDue(s.start)} inSeries={Boolean(s.seriesId)} />

      <p className="cluster">
        {event && (
          <Link className="btn" href={`/agenda/evenements/${event.id}`}>
            Ouvrir dans l&apos;agenda
          </Link>
        )}
        <LinkButton href={`/sport/seances/${s.workoutId}`}>Page complète de la séance</LinkButton>
      </p>
    </div>
  );
}
