import Link from "@/components/link";
import { formatDayYear } from "@/components/format";
import { Empty, Panel } from "@/components/hud";
import { SportSectionView } from "@/components/sport/section-view";
import { localDate } from "@/lib/time";
import { formatDistance } from "@/domains/sport/format";
import { GoalHallProposals } from "@/components/sport/goal-hall-proposal";
import { hallProposal, listGoals } from "@/domains/sport/goals";
import { getSportSettings } from "@/domains/sport/plan";
import { formatRaceTarget } from "@/domains/sport/progress";
import { RaceGoalCreate, TimeDisplayChoice } from "@/components/sport/race-goal";
import { parsePeriod } from "@/domains/sport/overview";
import { sectionData } from "@/domains/sport/sections";
import { listRunTemplates } from "@/domains/sport/run-templates";
import { RunTemplatesEditor } from "@/components/sport/run-templates";
import { AiAdvice } from "@/components/sport/ai-advice";
import { adviceAvailability, readAdvice } from "@/domains/sport/ai-advice";
import { getKeyring, getPool } from "@/server/runtime";
import { requireOwnerPage } from "@/server/session";

export const metadata = { title: "Sport — course" };

/** Course (plan unique 39) : les sorties de course à pied, leurs distances, et les objectifs de course. */
export default async function RunningPage({ searchParams }: { searchParams: Promise<{ periode?: string }> }) {
  await requireOwnerPage();
  const pool = getPool();
  const today = localDate();
  const period = parsePeriod((await searchParams).periode);
  const [data, goals, templates, settings, availability, advice] = await Promise.all([
    sectionData(pool, "course", period, today),
    listGoals(pool, today),
    listRunTemplates(pool),
    getSportSettings(pool),
    adviceAvailability(pool),
    readAdvice(pool, getKeyring()),
  ]);
  const proposals = goals
    .filter((g) => g.kind === "race" || g.sport === "running")
    .flatMap((g) => {
      const p = hallProposal(g);
      return p ? [{ goalId: g.id, ...p }] : [];
    });
  const running = goals.filter((g) => g.status === "active" && (g.kind === "race" || g.sport === "running"));
  return (
    <SportSectionView
      title="Course"
      intro="Tes sorties de course à pied, leur distance et leur dénivelé, et les objectifs de course."
      base="/sport/course"
      overview={data.overview}
      workouts={data.workouts}
      showPlan={false}
      actions={
        <Link className="btn" href="/sport/importer">
          Importer des courses
        </Link>
      }
    >
      <AiAdvice section="run" availability={availability} stored={advice} />
      {proposals.length > 0 && (
        <div style={{ gridColumn: "1 / -1" }}>
          <GoalHallProposals proposals={proposals} />
        </div>
      )}
      <Panel id="sorties" title="Modèles de sortie" span={12} aside={<Link href="/sport/planifier?section=course">Planifier</Link>}>
        <RunTemplatesEditor templates={templates} />
      </Panel>
      <Panel id="objectifs" title="Objectifs de course" span={12} aside={<Link href="/sport/progres">Progrès</Link>}>
        <div className="stack">
          <div className="row" style={{ flexWrap: "wrap", alignItems: "center" }}>
            <span className="tiny soft">Lire les cibles en</span>
            <TimeDisplayChoice key={settings.timeDisplay} value={settings.timeDisplay} />
          </div>
          {running.length === 0 ? (
            <Empty>Aucun objectif de course en cours. Ajoute ta prochaine course : elle se relie à l&apos;agenda et à ses mails.</Empty>
          ) : (
            <ul className="list">
              {running.map((g) => {
                const target =
                  g.kind === "race" && g.raceDistanceM && g.raceTargetSeconds
                    ? formatRaceTarget(g.raceDistanceM, g.raceTargetSeconds, settings.timeDisplay)
                    : null;
                return (
                  <li key={g.id}>
                    <Link href={`/sport/objectifs/${g.id}`}>
                      <b>{g.title}</b>
                    </Link>
                    <span className="tiny muted">
                      {g.eventName ? ` · ${g.eventName}` : ""}
                      {g.kind === "race" && g.raceOn ? ` · le ${formatDayYear(g.raceOn)}` : ""}
                      {g.kind === "race" && g.countdown ? ` · ${g.countdown.label}` : ""}
                      {g.raceDistanceM ? ` · ${formatDistance(g.raceDistanceM)}` : ""}
                      {target ? ` · objectif ${target.main} (${target.other})` : ""}
                      {g.progress ? ` · ${Math.round(g.progress.ratio * 100)} %` : ""}
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
          <RaceGoalCreate key={settings.timeDisplay} today={today} display={settings.timeDisplay} />
        </div>
      </Panel>
    </SportSectionView>
  );
}
