import { AddMenu } from "@/components/add-menu";
import { Empty, Panel } from "@/components/hud";
import { HabitEditor, HabitForm } from "@/components/journal/journal-forms";
import { formatDay } from "@/components/format";
import { localDate } from "@/lib/time";
import { describeAutoRule, describeFrequency, describeStreak } from "@/domains/journal/format";
import { habitBoard } from "@/domains/journal/habits";
import { SPORT_IDS, SPORTS } from "@/domains/sport/format";
import { getPool } from "@/server/runtime";
import { requireOwnerPage } from "@/server/session";

export const metadata = { title: "Habitudes" };

/**
 * Habitudes (lot 5, ADR 0029) : séries, réussite sur 30 jours, les 14
 * derniers jours ; créer, modifier, ordonner, arrêter. Une habitude peut se
 * cocher seule (séance, nuit, pas, pleine conscience).
 */
export default async function HabitsPage() {
  await requireOwnerPage();
  const today = localDate();
  const board = await habitBoard(getPool(), today);
  const sports = SPORT_IDS.map((s) => ({ id: s, label: SPORTS[s].label }));

  return (
    <div className="stack">
      <div className="row" style={{ alignItems: "flex-end", flexWrap: "wrap" }}>
        <div>
          <h1 className="page-title">Habitudes</h1>
          <p className="page-intro">
            Coche-les dans le journal du jour. Une habitude reliée à une règle se coche seule (une séance, une nuit assez longue, des pas) ;
            si tu la décoches, elle le reste.
          </p>
        </div>
        <AddMenu
          entries={[
            {
              id: "ajouter",
              label: "Ajouter une habitude",
              title: "Ajouter une habitude",
              wide: true,
              content: <HabitForm sports={sports} />,
            },
          ]}
        />
      </div>
      <div className="g">
        {board.length === 0 && (
          <Panel id="vide" title="Habitudes" span={12}>
            <Empty>
              Aucune habitude pour l&apos;instant. Ajoute la première avec « + Ajouter une habitude », ou importe le Habits Tracker de
              Notion.
            </Empty>
          </Panel>
        )}
        {board.map((h, i) => (
          <Panel
            key={h.habit.id}
            id={`habitude-${h.habit.id}`}
            title={h.habit.name}
            span={6}
            aside={<b>{h.streak.value ? `série : ${describeStreak(h.streak)}` : "pas de série"}</b>}
          >
            <div className="stack">
              <p className="tiny soft">
                {describeFrequency(h.habit)}
                {h.rate30 !== null && ` · ${Math.round(h.rate30 * 100)} % sur 30 jours`}
                {h.habit.autoRule && ` · ${describeAutoRule(h.habit.autoRule)}`}
                {h.habit.source === "notion" && " · importée de Notion"}
              </p>
              <ol className="habit-strip" aria-label={`${h.habit.name} : les 14 derniers jours`}>
                {h.recent.map((d) => (
                  <li key={d.day} data-done={d.done ? "" : undefined} data-off={d.scheduled ? undefined : ""}>
                    <span className="sr">
                      {formatDay(d.day)} : {d.done ? "fait" : d.scheduled ? "pas fait" : "pas prévu"}
                    </span>
                  </li>
                ))}
              </ol>
              <HabitEditor
                habit={{
                  id: h.habit.id,
                  name: h.habit.name,
                  frequency: h.habit.frequency,
                  weekdays: h.habit.weekdays,
                  plannedWeekdays: h.habit.plannedWeekdays,
                  timesPerWeek: h.habit.timesPerWeek,
                  autoRule: h.habit.autoRule,
                  measure: h.habit.measure,
                }}
                sports={sports}
                first={i === 0}
                last={i === board.length - 1}
              />
            </div>
          </Panel>
        ))}
      </div>
    </div>
  );
}
