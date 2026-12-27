import Link from "@/components/link";
import { Empty, Panel } from "@/components/hud";
import { SportSectionView } from "@/components/sport/section-view";
import { localDate } from "@/lib/time";
import { parsePeriod } from "@/domains/sport/overview";
import { listSkills } from "@/domains/sport/plan";
import { sectionData } from "@/domains/sport/sections";
import { rotationState } from "@/domains/sport/workouts";
import { getPool } from "@/server/runtime";
import { requireOwnerPage } from "@/server/session";

export const metadata = { title: "Sport — salle" };

/**
 * Salle (plan unique 39) : musculation, calisthenics, cardio et mobilité,
 * la rotation et les jours prévus. Les réglages restent dans la page Plan.
 */
export default async function GymPage({ searchParams }: { searchParams: Promise<{ periode?: string }> }) {
  await requireOwnerPage();
  const pool = getPool();
  const today = localDate();
  const period = parsePeriod((await searchParams).periode);
  const [data, state, skills] = await Promise.all([
    sectionData(pool, "salle", period, today),
    rotationState(pool, today),
    listSkills(pool),
  ]);
  const next = state.plan.kind === "none" ? null : state.plan.routine;
  return (
    <SportSectionView
      title="Salle"
      intro="Musculation, calisthenics, cardio et mobilité : les séances faites, la rotation et ce qui était prévu."
      base="/sport/salle"
      overview={data.overview}
      workouts={data.workouts}
      showPlan
    >
      <Panel id="rotation" title="Rotation" span={6} aside={<Link href="/sport/plan">Régler</Link>}>
        {state.routines.length === 0 ? (
          <Empty>
            Pas encore de rotation : crée tes séances dans <Link href="/sport/plan">Plan</Link>.
          </Empty>
        ) : (
          <div className="stack">
            {next && (
              <p>
                {state.plan.kind === "done" ? "Faite aujourd'hui" : "Prochaine"} : <b>{next.name}</b>
              </p>
            )}
            <ol className="list" aria-label="Séances de la rotation">
              {state.routines.map((r) => (
                <li key={r.id}>{r.name}</li>
              ))}
            </ol>
          </div>
        )}
      </Panel>
      <Panel id="competences" title="Compétences" span={6} aside={<b>{skills.length}</b>}>
        {skills.length === 0 ? (
          <Empty>Aucune compétence suivie.</Empty>
        ) : (
          <ul className="list">
            {skills.map((s) => (
              <li key={s.id}>{s.name}</li>
            ))}
          </ul>
        )}
        <p className="tiny">
          <Link href="/sport/plan#competences">Étapes et réglages →</Link>
        </p>
      </Panel>
    </SportSectionView>
  );
}
