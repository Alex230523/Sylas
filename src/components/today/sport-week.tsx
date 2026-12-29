import type { ReactNode } from "react";
import type { SportWeek, SportWeekMark } from "@/lib/today";

const DAYS = ["lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi", "dimanche"];
const GYM_TEXT: Record<SportWeekMark, string> = { done: "faite", planned: "prévue", missed: "manquée", rest: "repos" };
const RUN_TEXT: Record<SportWeekMark, string> = { done: "faite", planned: "prévue", missed: "manquée", rest: "pas de course" };

const km = (value: number) => value.toLocaleString("fr-BE", { maximumFractionDigits: 1 });

/**
 * La semaine de sport d'Aujourd'hui (style Givre, maquette validée) : à gauche, une ligne de sept
 * pastilles pour la salle et une pour la course ; à droite, les chiffres. Ce composant ne connaît
 * aucune donnée de santé : les pas et le poids arrivent par `health`, que la page ne remplit que
 * zone santé ouverte. L'état de chaque jour s'écrit aussi en toutes lettres (tableau lu par un
 * lecteur d'écran), jamais par la couleur seule.
 */
export function SportWeekSummary({ week, health }: { week: SportWeek; health?: ReactNode }) {
  const reached = week.gymTarget !== null && week.gymDone >= week.gymTarget;
  return (
    <section className="sport-week" aria-label="Sport, cette semaine">
      <div className="sport-week-track">
        <table>
          <caption className="sr">Salle et course, jour par jour, du lundi au dimanche</caption>
          <thead>
            <tr>
              <td />
              {week.days.map((d, i) => (
                <th key={d.day} scope="col" data-today={d.today || undefined}>
                  <span aria-hidden="true">{DAYS[i]![0]!.toUpperCase()}</span>
                  <span className="sr">
                    {DAYS[i]}
                    {d.today ? " (aujourd'hui)" : ""}
                  </span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {(["gym", "run"] as const).map((row) => (
              <tr key={row}>
                <th scope="row">{row === "gym" ? "Salle" : "Course"}</th>
                {week.days.map((d) => (
                  <td key={d.day} data-today={d.today || undefined}>
                    <span className="sport-mark" data-state={d[row]}>
                      <span aria-hidden="true">{d[row] === "done" ? "✓" : ""}</span>
                      <span className="sr">{(row === "gym" ? GYM_TEXT : RUN_TEXT)[d[row]]}</span>
                    </span>
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
        <p className="sport-week-legend" aria-hidden="true">
          <span className="sport-mark" data-state="done">
            ✓
          </span>
          fait
          <span className="sport-mark" data-state="planned" />
          prévu
          <span className="sport-mark" data-state="rest" />
          repos
        </p>
      </div>
      <dl className="sport-week-stats">
        <div data-reached={reached || undefined}>
          <dt>Salle</dt>
          <dd className="mono">
            {week.gymDone}
            {week.gymTarget !== null && <span className="sport-week-of"> / {week.gymTarget}</span>}
          </dd>
          <dd className="sport-week-note">
            {reached ? "objectif de la semaine atteint" : `séance${week.gymDone > 1 ? "s" : ""} cette semaine`}
          </dd>
          <dd className="sport-week-note">{week.previous.gymDone} la semaine passée</dd>
        </div>
        <div>
          <dt>Course</dt>
          <dd className="mono">
            {km(week.runKm)}
            <span className="sport-week-of"> km</span>
          </dd>
          <dd className="sport-week-note">
            {week.runs === 0 ? "pas encore de sortie cette semaine" : `${week.runs} sortie${week.runs > 1 ? "s" : ""} cette semaine`}
          </dd>
          <dd className="sport-week-note">
            {week.previous.runs === 0 ? "aucune la semaine passée" : `${km(week.previous.runKm)} km la semaine passée`}
          </dd>
        </div>
        {week.streakWeeks >= 2 && (
          <div>
            <dt>Régularité</dt>
            <dd className="mono">
              {week.streakWeeks}
              <span className="sport-week-of"> semaines</span>
            </dd>
            <dd className="sport-week-note">d&apos;affilée avec au moins une séance</dd>
          </div>
        )}
        {health}
      </dl>
    </section>
  );
}
