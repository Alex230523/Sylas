import { LinkButton } from "@/components/hud";
import Link from "@/components/link";
import { formatDay } from "../format";
import { Empty, Panel } from "../hud";
import { CaptureDayButton, EntryEditor, HabitChecklist } from "./journal-forms";
import { addDays } from "@/lib/time";
import { describeFrequency, describeStreak, longDay, moodLabel } from "@/domains/journal/format";
import type { DaySnapshot, JournalDay, JournalEntry } from "@/domains/journal/entries";
import type { HabitDay } from "@/domains/journal/habits";

/**
 * Une journée du journal (lot 5, ADR 0029) : les habitudes du jour, la
 * journée telle que SYLAS l'a photographiée (ou telle qu'il la voit, tant
 * qu'elle n'est pas notée), l'humeur et le texte d'Alex. Composant serveur
 * partagé par /journal (aujourd'hui) et /journal/AAAA-MM-JJ ; les données
 * arrivent de la page (src/app/(owner)/journal/day-data.ts).
 */
export type JournalDayData = {
  day: string;
  today: string;
  entry: JournalEntry | null;
  facts: DaySnapshot;
  habits: HabitDay[];
  moods: { day: string; mood: number | null }[];
  recent: JournalDay[];
};

function Snapshot({ facts }: { facts: DaySnapshot }) {
  const empty = !facts.events.length && !facts.workouts.length && !facts.tasksDone.length && !facts.places.length;
  if (empty) return <Empty>Rien de noté dans l&apos;agenda, les séances ou les tâches ce jour-là.</Empty>;
  return (
    <dl className="facts">
      {facts.events.length > 0 && (
        <>
          <dt>Rendez-vous</dt>
          <dd>
            <ul className="list" style={{ gap: 2 }}>
              {facts.events.map((e, i) => (
                <li key={`${e.title}-${i}`}>
                  {e.time && <span className="mono tiny muted">{e.time} </span>}
                  {e.title}
                </li>
              ))}
            </ul>
          </dd>
        </>
      )}
      {facts.places.length > 0 && (
        <>
          <dt>Lieux</dt>
          <dd>{facts.places.join(" · ")}</dd>
        </>
      )}
      {facts.workouts.length > 0 && (
        <>
          <dt>Séances</dt>
          <dd>
            <ul className="list" style={{ gap: 2 }}>
              {facts.workouts.map((w, i) => (
                <li key={`${w.title}-${i}`}>
                  {w.title}
                  <span className="mono tiny muted">{[w.duration, w.distance].filter(Boolean).map((v) => ` · ${v}`)}</span>
                </li>
              ))}
            </ul>
          </dd>
        </>
      )}
      {facts.tasksDone.length > 0 && (
        <>
          <dt>Tâches faites</dt>
          <dd>
            <ul className="list" style={{ gap: 2 }}>
              {facts.tasksDone.map((t, i) => (
                <li key={`${t}-${i}`}>{t}</li>
              ))}
            </ul>
          </dd>
        </>
      )}
    </dl>
  );
}

export function JournalDayView({ data }: { data: JournalDayData }) {
  const { day, today, entry, facts, habits, moods, recent } = data;
  const isToday = day === today;
  const previous = addDays(day, -1);
  const next = addDays(day, 1);

  return (
    <div className="stack">
      <div className="row" style={{ alignItems: "flex-end", flexWrap: "wrap" }}>
        <div>
          <h1 className="page-title">{isToday ? "Journal" : `Journal du ${longDay(day)}`}</h1>
          <p className="page-intro">
            {isToday ? `${longDay(day).replace(/^./, (c) => c.toUpperCase())}. ` : ""}
            SYLAS note la journée ; tu y ajoutes ton humeur et tes mots. Tes mots et la journée notée sont chiffrés dans la base ; rien ne
            part chez Claude.
          </p>
        </div>
        <nav className="cluster" aria-label="Jours du journal">
          <LinkButton href={`/journal/${previous}`} icon="back">
            {formatDay(previous)}
          </LinkButton>
          {!isToday && (
            <LinkButton href={next >= today ? "/journal" : `/journal/${next}`} icon="next">
              {next >= today ? "Aujourd'hui" : formatDay(next)}
            </LinkButton>
          )}
        </nav>
      </div>

      <div className="g">
        <Panel
          id="habitudes"
          title="Habitudes"
          span={6}
          aside={
            <b>
              {habits.filter((h) => h.state === "done").length}/{habits.length}
            </b>
          }
        >
          {habits.length === 0 ? (
            <Empty>
              Aucune habitude. Crée-les dans <Link href="/journal/habitudes">Habitudes</Link>, ou importe celles du Habits Tracker de Notion
              (docs/runbooks/importer-depuis-notion.md).
            </Empty>
          ) : (
            <HabitChecklist
              day={day}
              habits={habits.map((h) => ({
                id: h.habit.id,
                name: h.habit.name,
                state: h.state,
                automatic: h.automatic,
                scheduled: h.scheduled,
                measure: h.habit.measure && h.measured ? { kind: h.habit.measure, ...h.measured } : null,
                detail: [
                  describeFrequency(h.habit),
                  h.habit.frequency === "weekly" ? `${h.weekDone}/${h.habit.timesPerWeek} cette semaine` : "",
                  h.streak.value ? `série de ${describeStreak(h.streak)}` : "",
                ]
                  .filter(Boolean)
                  .join(" · "),
              }))}
            />
          )}
        </Panel>

        <Panel
          id="journee"
          title="La journée"
          span={6}
          aside={<span className="tiny">{entry?.factsAt ? "notée" : isToday ? "pas encore notée" : "telle qu'elle est connue"}</span>}
        >
          <div className="stack">
            <Snapshot facts={facts} />
            <CaptureDayButton day={day} />
            {!entry?.factsAt && isToday && (
              <p className="tiny soft">Notée seule ce soir à l&apos;heure du rappel, même si tu n&apos;écris rien.</p>
            )}
          </div>
        </Panel>

        <Panel
          id="ecrire"
          title={isToday ? "Ce soir" : "Mon journal"}
          span={12}
          aside={entry?.writtenAt ? <span className="tiny">écrit</span> : undefined}
        >
          <EntryEditor day={day} mood={entry?.mood ?? null} text={entry?.text ?? null} isToday={isToday} />
        </Panel>

        <Panel id="humeur" title="Humeur, 30 derniers jours" span={12}>
          <ol className="mood-strip" aria-label="Humeur des 30 derniers jours">
            {moods.map((m) => (
              <li key={m.day} data-mood={m.mood ?? undefined}>
                {/* Le chiffre visible fait partie du nom du lien (WCAG 2.5.3) : « jeu. 3 déc. : 4 (Bonne) ». */}
                <Link href={m.day === today ? "/journal" : `/journal/${m.day}`}>
                  <span className="sr">{formatDay(m.day)} : </span>
                  {m.mood ? (
                    <>
                      {m.mood}
                      <span className="sr"> ({moodLabel(m.mood)})</span>
                    </>
                  ) : (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="sr">pas d&apos;humeur notée</span>
                    </>
                  )}
                </Link>
              </li>
            ))}
          </ol>
          {recent.length > 0 && (
            <details style={{ marginTop: 12 }}>
              <summary className="tiny">Entrées des 60 derniers jours</summary>
              <ul className="list" style={{ gap: 4, marginTop: 8 }}>
                {recent.map((e) => (
                  <li key={e.id} className="row">
                    <Link href={e.day === today ? "/journal" : `/journal/${e.day}`}>{longDay(e.day)}</Link>
                    <span className="tiny muted">
                      {moodLabel(e.mood) ?? "—"}
                      {e.written ? "" : " · journée notée seulement"}
                    </span>
                  </li>
                ))}
              </ul>
            </details>
          )}
        </Panel>
      </div>
    </div>
  );
}
