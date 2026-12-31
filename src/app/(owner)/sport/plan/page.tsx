import Link from "@/components/link";
import { Panel } from "@/components/hud";
import { WeekAdviceList, WeekFigures, WeekGrid } from "@/components/sport/week-plan";
import { dayLabel } from "@/domains/sport/coach";
import { READINESS_LABELS } from "@/domains/sport/readiness";
import { loadWeekPlan } from "@/domains/sport/week-plan-store";
import { addDays, isLocalDate, localDate, startOfWeek } from "@/lib/time";
import { SportOverviewTabs } from "@/components/sport/sub-tabs";
import { ExerciseLibrary } from "@/components/sport/exercise-library";
import { RoutineEditor, SkillsEditor, TrainingSettings } from "@/components/sport/plan-editor";
import { listExercises, listRoutines, listSkills, getSportSettings } from "@/domains/sport/plan";
import { getPool } from "@/server/runtime";
import { requireOwnerPage } from "@/server/session";

export const metadata = { title: "Plan d'entraînement" };

/**
 * Plan (lot 5) : la rotation des séances de salle (A → B → C → D → A…), les
 * jours d'entraînement, la forme du jour, et les compétences de calisthenics.
 * Plan unique 40 : chaque séance type détaille ses exercices, pris dans la
 * bibliothèque ; une séance faite garde ce qu'était le modèle ce jour-là.
 * Refonte du 30/12/2026 : la page s'ouvre sur la semaine jour par jour (`?semaine=` pour une autre) et
 * ses conseils ; les réglages du plan suivent.
 */
export default async function PlanPage({ searchParams }: { searchParams: Promise<{ semaine?: string }> }) {
  await requireOwnerPage();
  const pool = getPool();
  const today = localDate();
  const asked = (await searchParams).semaine;
  const weekStart = startOfWeek(asked && isLocalDate(asked) ? asked : today);
  const [plan, routines, skills, settings, library] = await Promise.all([
    loadWeekPlan(pool, weekStart, today),
    listRoutines(pool),
    listSkills(pool),
    getSportSettings(pool),
    listExercises(pool),
  ]);
  return (
    <div className="stack">
      <div>
        <h1 className="page-title">Plan d&apos;entraînement</h1>
        <p className="page-intro">
          La rotation avance sur les séances faites : la suivante est celle qui suit la dernière faite, quel que soit le jour. Une séance
          sautée ne fait pas avancer la rotation.
        </p>
      </div>
      <SportOverviewTabs current="plan" />
      <div className="g">
        <Panel
          id="semaine"
          title={plan.thisWeek ? "Cette semaine" : `Semaine du ${dayLabel(weekStart)}`}
          span={12}
          aside={
            <span className="cluster">
              <Link className="btn small" href={`/sport/plan?semaine=${addDays(weekStart, -7)}`}>
                ← Semaine précédente
              </Link>
              {!plan.thisWeek && (
                <Link className="btn small" href="/sport/plan">
                  Cette semaine
                </Link>
              )}
              <Link className="btn small" href={`/sport/plan?semaine=${addDays(weekStart, 7)}`}>
                Semaine suivante →
              </Link>
            </span>
          }
        >
          <div className="stack">
            <WeekFigures week={plan.week} />
            <WeekGrid week={plan.week} />
            <p className="tiny soft" style={{ margin: 0 }}>
              Clique une séance pour son rendez-vous. Chaque séance prévue a son créneau dans l&apos;agenda : la déplacer là-bas la déplace
              ici. <Link href="/sport/planifier">Ajouter une séance</Link>
            </p>
          </div>
        </Panel>
        <Panel
          id="conseils-semaine"
          title="Conseils, d'après ce que tu as fait"
          span={12}
          aside={
            plan.readiness && plan.readiness !== "unknown" ? (
              <span className="tiny">Forme du jour : {READINESS_LABELS[plan.readiness].toLowerCase()}</span>
            ) : undefined
          }
        >
          <div className="stack">
            <WeekAdviceList advice={plan.advice} hasSessions={plan.week.stats.total > 0} />
            <p className="tiny soft" style={{ margin: 0 }}>
              Règles calculées dans SYLAS, à partir des séances faites, prévues et de la forme du jour. Décaler plutôt qu&apos;alléger : tu
              choisis d&apos;un clic, rien ne bouge seul. Ce n&apos;est pas un avis médical.
            </p>
          </div>
        </Panel>
        <Panel
          id="rotation"
          title="Rotation"
          span={6}
          aside={
            <b>
              {routines.length} séance{routines.length > 1 ? "s" : ""}
            </b>
          }
        >
          <RoutineEditor routines={routines} library={library} />
        </Panel>
        <Panel id="jours" title="Jours et forme" span={6}>
          <TrainingSettings
            weekdays={settings.trainingWeekdays}
            readinessEnabled={settings.readinessEnabled}
            coachEnabled={settings.coachEnabled}
          />
          <p className="tiny soft" style={{ marginTop: 12 }}>
            Forme du jour : après une nuit courte, une variabilité cardiaque en baisse ou un pouls au repos plus haut que d&apos;habitude
            (mesures d&apos;Apple Santé), la version allégée de la séance prévue est proposée. Ce n&apos;est pas un avis médical.
          </p>
        </Panel>
        <Panel
          id="bibliotheque"
          title="Bibliothèque d'exercices"
          span={12}
          aside={
            <b>
              {library.length} exercice{library.length > 1 ? "s" : ""}
            </b>
          }
        >
          <ExerciseLibrary exercises={library} />
        </Panel>
        <Panel id="competences" title="Compétences de calisthenics" span={12} aside={<b>{skills.length}</b>}>
          <SkillsEditor skills={skills} />
        </Panel>
      </div>
    </div>
  );
}
