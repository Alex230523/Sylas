import Link from "@/components/link";
import { Empty } from "@/components/hud";
import { formatMinutes, formatShortDay } from "@/components/format";
import { dayLabel } from "@/domains/sport/coach";
import { PLAN_SECTIONS } from "@/domains/sport/running";
import { adviceText, dayColors, ENTRY_STATE_LABELS, type WeekAdvice, type WeekEntry, type WeekView } from "@/domains/sport/week-plan";
import { ShiftButtons } from "./plan-shift";

const WEEKDAY = new Intl.DateTimeFormat("fr-BE", { weekday: "short", timeZone: "UTC" });
const weekday = (day: string) => WEEKDAY.format(new Date(`${day}T12:00:00Z`)).replace(".", "");

/** Une séance prévue ouvre sa fenêtre (rendez-vous, programme) ; une séance faite ouvre sa fiche. */
const entryHref = (e: WeekEntry) =>
  e.state === "planned" || e.state === "missed" ? `/sport/plan/seance/${e.id}` : `/sport/seances/${e.id}/fiche`;

/** Les quatre chiffres de la semaine. */
export function WeekFigures({ week }: { week: WeekView }) {
  const s = week.stats;
  const sections = s.bySection.map((b) => `${b.count} ${PLAN_SECTIONS[b.section].toLowerCase()}`).join(" · ");
  const rest = s.restDays.length;
  const tiles: [string, string, string][] = [
    ["Au programme", String(s.total), sections || "rien de prévu"],
    [
      "Faites",
      `${s.done} sur ${s.total}`,
      [s.pending ? `${s.pending} à confirmer` : "", s.missed ? `${s.missed} manquée${s.missed > 1 ? "s" : ""}` : ""]
        .filter(Boolean)
        .join(" · "),
    ],
    [
      "Temps prévu",
      s.plannedMinutes ? formatMinutes(s.plannedMinutes) : "—",
      s.doneMinutes ? `dont ${formatMinutes(s.doneMinutes)} déjà faites` : "",
    ],
    ["Jours de repos", String(rest), rest > 0 && rest <= 3 ? s.restDays.map(weekday).join(", ") : ""],
  ];
  return (
    <dl className="sport-overview">
      {tiles.map(([label, value, note]) => (
        <div key={label} className="sport-overview-tile">
          <dt className="tiny muted">{label}</dt>
          <dd>
            <b>{value}</b>
            {note && <span className="tiny muted"> · {note}</span>}
          </dd>
        </div>
      ))}
    </dl>
  );
}

/**
 * La semaine jour par jour (refonte du 30/12/2026). Un jour avec deux activités porte leurs deux couleurs,
 * moitié-moitié ; la couleur double toujours un texte (le nom de l'activité), elle ne dit rien seule.
 */
export function WeekGrid({ week }: { week: WeekView }) {
  return (
    <ol className="week-plan" aria-label={`Semaine du ${dayLabel(week.weekStart)}`}>
      {week.days.map((d) => {
        const colors = dayColors(d.sections);
        return (
          <li key={d.day} className="week-plan-day" data-today={d.today || undefined} data-past={d.past || undefined}>
            <span className="week-plan-stripe" data-a={colors[0]} data-b={colors[1] ?? colors[0]} aria-hidden="true" />
            <h3 className="week-plan-date">
              <span>{weekday(d.day)}</span> {formatShortDay(d.day)}
              {d.today && <span className="tiny muted"> · aujourd&apos;hui</span>}
            </h3>
            {d.entries.length === 0 ? (
              <p className="tiny soft">Repos</p>
            ) : (
              <ul className="week-plan-entries">
                {d.entries.map((e) => (
                  <li key={e.id}>
                    <Link className="week-plan-entry" data-section={e.section} data-state={e.state} href={entryHref(e)}>
                      <b>{e.name}</b>
                      <span className="tiny">
                        {PLAN_SECTIONS[e.section]} · {e.time}
                        {e.minutes ? ` · ${formatMinutes(e.minutes)}` : ""}
                      </span>
                      <span className="tiny week-plan-state">{ENTRY_STATE_LABELS[e.state]}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </li>
        );
      })}
    </ol>
  );
}

/** Les conseils de la semaine, chacun avec son bouton « Décaler » quand un jour libre existe. */
export function WeekAdviceList({ advice, hasSessions }: { advice: WeekAdvice[]; hasSessions: boolean }) {
  if (advice.length === 0)
    return (
      <Empty>
        {hasSessions
          ? "Rien à changer : pas de séance manquée, pas de séances dures collées, du repos dans la semaine."
          : "Rien de prévu ni de fait ces jours-ci : il n'y a pas encore de quoi conseiller."}
      </Empty>
    );
  return (
    <ul className="list" aria-label="Conseils de la semaine">
      {advice.map((a, i) => {
        const text = adviceText(a);
        return (
          <li key={a.entry?.id ?? i} className="stack" style={{ gap: 6 }}>
            <p style={{ margin: 0 }}>
              <b>{text.title}</b>
            </p>
            {text.reason && (
              <p className="tiny soft" style={{ margin: 0 }}>
                {text.reason}
              </p>
            )}
            {a.entry && a.shiftTo && (
              <ShiftButtons id={a.entry.id} name={a.entry.name} days={[{ date: a.shiftTo, label: dayLabel(a.shiftTo) }]} />
            )}
          </li>
        );
      })}
    </ul>
  );
}
