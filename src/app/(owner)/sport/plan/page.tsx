import { Panel } from "@/components/hud";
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
 */
export default async function PlanPage() {
  await requireOwnerPage();
  const pool = getPool();
  const [routines, skills, settings, library] = await Promise.all([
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
