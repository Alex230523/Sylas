import Link from "@/components/link";
import { LinkButton, Panel } from "@/components/hud";
import { WeekAdvisorBlock } from "@/components/sport/week-advisor";
import { WeekFigures, WeekGrid } from "@/components/sport/week-plan";
import { CoachPanels } from "@/components/sport/coach-panels";
import { weekAdvisor } from "@/domains/sport/advisor";
import { weekProposal } from "@/domains/sport/coach-store";
import { dayLabel } from "@/domains/sport/coach";
import { READINESS_LABELS } from "@/domains/sport/readiness";
import { loadWeekPlan } from "@/domains/sport/week-plan-store";
import { addDays, isLocalDate, localDate, startOfWeek } from "@/lib/time";
import { SportOverviewTabs } from "@/components/sport/sub-tabs";
import { ExerciseLibrary } from "@/components/sport/exercise-library";
import { RoutineEditor, SkillsEditor, TrainingSettings } from "@/components/sport/plan-editor";
import { listExercises, listRoutines, listSkills, getSportSettings } from "@/domains/sport/plan";
import { getKeyring, getPool } from "@/server/runtime";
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
export default async function PlanPage({
  searchParams,
}: {
  searchParams: Promise<{ semaine?: string; salle?: string; course?: string; filtre?: string }>;
}) {
  await requireOwnerPage();
  const pool = getPool();
  const today = localDate();
  const query = await searchParams;
  const asked = query.semaine;
  const weekStart = startOfWeek(asked && isLocalDate(asked) ? asked : today);
  // Le formulaire « Séances autorisées » envoie `filtre=1` et seulement les cases cochées ; un lien, `salle=0` ou `course=0`.
  const allowed = query.filtre
    ? { salle: query.salle === "1", course: query.course === "1" }
    : { salle: query.salle !== "0", course: query.course !== "0" };
  const [plan, advisor, coach, routines, skills, settings, library] = await Promise.all([
    loadWeekPlan(pool, weekStart, today),
    weekAdvisor(pool, getKeyring(), today),
    weekProposal(pool, { weekStart, allowed }),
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
              <LinkButton href={`/sport/plan?semaine=${addDays(weekStart, -7)}`} icon="back">
                Semaine précédente
              </LinkButton>
              {!plan.thisWeek && (
                <Link className="btn small" href="/sport/plan">
                  Cette semaine
                </Link>
              )}
              <LinkButton href={`/sport/plan?semaine=${addDays(weekStart, 7)}`} icon="next">
                Semaine suivante
              </LinkButton>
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
          title="Conseil de la semaine"
          span={12}
          aside={
            advisor.readiness && advisor.readiness !== "unknown" ? (
              <span className="tiny">Forme du jour : {READINESS_LABELS[advisor.readiness].toLowerCase()}</span>
            ) : undefined
          }
        >
          <div className="stack">
            <WeekAdvisorBlock advisor={advisor} />
            <p className="tiny soft" style={{ margin: 0 }}>
              Un seul conseiller : les règles calculées dans SYLAS (séances faites, prévues, forme du jour) et, si tu en as demandé un, le
              conseil de l&apos;IA. Forme basse : décaler ou alléger, tu choisis. Rien ne bouge seul. Ce n&apos;est pas un avis médical.
            </p>
          </div>
        </Panel>
        {/* La semaine entière proposée par les règles (plan 44), ici depuis le 31/12/2026 : plus de page à part. */}
        {coach.enabled && weekStart >= startOfWeek(today) ? (
          <CoachPanels
            view={coach}
            days={Array.from({ length: 7 }, (_, i) => addDays(weekStart, i)).map((date) => ({ date, label: dayLabel(date) }))}
            allowed={allowed}
            weekStart={weekStart}
          />
        ) : (
          !coach.enabled && (
            <Panel id="proposition" title="Proposition pour la semaine" span={12}>
              <p className="tiny soft" style={{ margin: 0 }}>
                SYLAS peut aussi proposer une semaine entière, calculée sur place par des règles, sans IA : coche « Proposer une semaine
                d&apos;entraînement » dans <Link href="#jours">Jours et forme</Link>, plus bas.
              </p>
            </Panel>
          )
        )}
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
