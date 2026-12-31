import Link from "@/components/link";
import { Empty, Panel } from "@/components/hud";
import { SportSectionView } from "@/components/sport/section-view";
import { localDate } from "@/lib/time";
import { parsePeriod } from "@/domains/sport/overview";
import { sectionData } from "@/domains/sport/sections";
import { nextRoutine } from "@/domains/sport/rotation";
import { lastDoneRoutineId, rotationState } from "@/domains/sport/workouts";
import { AiAdvice } from "@/components/sport/ai-advice";
import { RoutineLoadsBlock } from "@/components/sport/routine-loads";
import { routineLoads } from "@/domains/sport/routine-loads";
import { adviceAvailability, readAdvice } from "@/domains/sport/ai-advice";
import { getKeyring, getPool } from "@/server/runtime";
import { requireOwnerPage } from "@/server/session";

export const metadata = { title: "Sport — salle" };

/**
 * Salle (plan unique 39) : musculation, cardio et mobilité (la calisthénie a son onglet),
 * la rotation et les jours prévus. Les réglages restent dans la page Plan.
 */
export default async function GymPage({ searchParams }: { searchParams: Promise<{ periode?: string }> }) {
  await requireOwnerPage();
  const pool = getPool();
  const today = localDate();
  const period = parsePeriod((await searchParams).periode);
  const [data, state, availability, advice] = await Promise.all([
    sectionData(pool, "salle", period, today),
    rotationState(pool, today),
    adviceAvailability(pool),
    readAdvice(pool, getKeyring()),
  ]);
  const next = state.plan.kind === "none" ? null : state.plan.routine;
  // La séance qui vient : celle du jour si elle reste à faire, sinon la suivante de la rotation. Ses charges
  // viennent de la règle de progression.
  const upcoming = state.plan.kind === "done" ? nextRoutine(state.routines, await lastDoneRoutineId(pool)) : next;
  const loads = upcoming ? await routineLoads(pool, upcoming.id) : null;
  // Ce que l'IA a dit d'un exercice, rangé par nom : un commentaire, à côté de la charge de la règle.
  const comments = Object.fromEntries(
    (advice?.advice.gym.next ?? []).flatMap((n) => {
      const name = advice!.exercises[n.ref];
      return name ? [[name, [n.proposal, n.why].filter(Boolean).join(" — ")]] : [];
    }),
  );
  return (
    <SportSectionView
      title="Salle"
      intro="Musculation, cardio et mobilité : les séances faites, la rotation et ce qui était prévu."
      base="/sport/salle"
      overview={data.overview}
      workouts={data.workouts}
      showPlan
    >
      <AiAdvice section="gym" availability={availability} stored={advice} />
      {loads && loads.lines.length > 0 && (
        <Panel id="prochaine-seance" title={`Prochaine séance · ${loads.routineName}`} span={12}>
          <RoutineLoadsBlock loads={loads} comments={comments} />
        </Panel>
      )}
      <Panel id="rotation" title="Rotation" span={12} aside={<Link href="/sport/plan">Régler</Link>}>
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
    </SportSectionView>
  );
}
