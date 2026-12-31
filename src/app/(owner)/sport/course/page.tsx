import Link from "@/components/link";
import { formatDayYear } from "@/components/format";
import { Empty, Panel, TabLinks } from "@/components/hud";
import { RunRoutesMap } from "@/components/sport/workout-sheet-parts";
import { formatDay } from "@/components/format";
import {
  bestEfforts,
  FORECAST_WINDOW_DAYS,
  RUN_DISTANCES,
  runForecasts,
  weekLoad,
  weekLoadSentence,
  type RunDistanceId,
} from "@/domains/sport/run-forecast";
import { recentRunRoutes } from "@/domains/sport/run-routes";
import { workoutFacts } from "@/domains/sport/workouts";
import { baseMapStatus } from "@/domains/travel/map-files";
import { mapDirectory } from "@/lib/env";
import { SportSectionView } from "@/components/sport/section-view";
import { localDate } from "@/lib/time";
import { formatDistance } from "@/domains/sport/format";
import { GoalHallProposals } from "@/components/sport/goal-hall-proposal";
import { hallProposal, listGoals } from "@/domains/sport/goals";
import { getSportSettings } from "@/domains/sport/plan";
import { formatRaceTarget, raceTimeText } from "@/domains/sport/progress";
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

const VIEWS = [
  { id: "apercu", label: "Vue d'ensemble" },
  { id: "sorties", label: "Sorties" },
  { id: "modeles", label: "Modèles de sortie" },
  { id: "previsions", label: "Prévisions" },
  { id: "objectifs", label: "Objectifs" },
] as const;
type View = (typeof VIEWS)[number]["id"];

/**
 * Course (plan unique 39, refonte du 30/12/2026) : cinq vues par adresse (`?vue=`) — la vue d'ensemble
 * (chiffres, carte des parcours, charge de la semaine), les sorties, les modèles, les prévisions par
 * distance et les objectifs de course.
 */
export default async function RunningPage({ searchParams }: { searchParams: Promise<{ periode?: string; vue?: string }> }) {
  await requireOwnerPage();
  const pool = getPool();
  const today = localDate();
  const query = await searchParams;
  const period = parsePeriod(query.periode);
  const view: View = VIEWS.find((v) => v.id === query.vue)?.id ?? "apercu";
  const [data, goals, templates, settings, availability, advice, facts, routes, baseMap] = await Promise.all([
    sectionData(pool, "course", period, today),
    listGoals(pool, today),
    listRunTemplates(pool),
    getSportSettings(pool),
    adviceAvailability(pool),
    readAdvice(pool, getKeyring()),
    workoutFacts(pool),
    view === "apercu" ? recentRunRoutes(pool, getKeyring()) : [],
    view === "apercu" ? baseMapStatus(mapDirectory()) : null,
  ]);
  const efforts = bestEfforts(facts);
  const forecasts = runForecasts(facts, today);
  const load = weekLoadSentence(weekLoad(facts, today));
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
      showOverview={view === "apercu"}
      showWorkouts={view === "sorties"}
      tabs={
        <TabLinks
          label="Dans Course"
          tabs={VIEWS.map((v) => ({
            href: v.id === "apercu" ? "/sport/course" : `/sport/course?vue=${v.id}`,
            label: v.label,
            current: v.id === view,
          }))}
        />
      }
      actions={
        <Link className="btn" href="/sport/importer">
          Importer des courses
        </Link>
      }
    >
      {view === "apercu" && <AiAdvice section="run" availability={availability} stored={advice} />}
      {(view === "apercu" || view === "objectifs") && proposals.length > 0 && (
        <div style={{ gridColumn: "1 / -1" }}>
          <GoalHallProposals proposals={proposals} />
        </div>
      )}
      {view === "apercu" && (
        <>
          {load && (
            <p className="tiny soft" style={{ gridColumn: "1 / -1", margin: 0 }}>
              {load}
            </p>
          )}
          <Panel id="parcours" title="Tes parcours" span={12} aside={<b>{routes.length}</b>}>
            {routes.length === 0 ? (
              <Empty>
                Aucune sortie avec un tracé pour l&apos;instant. Un tracé vient de la montre ou d&apos;un fichier importé (GPX, TCX, FIT).
              </Empty>
            ) : baseMap?.installed ? (
              <RunRoutesMap
                routes={routes.map((r) => ({
                  id: r.id,
                  label: `${r.title} · ${r.distanceM ? `${formatDistance(r.distanceM)} · ` : ""}${formatDay(r.day)}`,
                  coordinates: r.coordinates,
                }))}
              />
            ) : (
              <p className="alert" data-tone="warning">
                La carte hors ligne n&apos;est pas encore posée sur le NAS : suis le runbook « Carte sur le NAS ». Tes {routes.length}{" "}
                sorties avec tracé sont dans l&apos;onglet Sorties.
              </p>
            )}
          </Panel>
          <Panel id="meilleurs" title="Meilleurs temps" span={12} aside={<Link href="/sport/course?vue=previsions">Prévisions</Link>}>
            <BestEfforts efforts={efforts} display={settings.timeDisplay} />
          </Panel>
        </>
      )}
      {view === "previsions" && (
        <>
          <Panel id="previsions" title="Prévisions par distance" span={12}>
            {!forecasts ? (
              <Empty>
                Pas de sortie d&apos;au moins 3 km sur les {FORECAST_WINDOW_DAYS} derniers jours : rien à prévoir pour l&apos;instant.
              </Empty>
            ) : (
              <div className="stack">
                <table className="run-forecast">
                  <caption className="sr">Temps prévus par distance</caption>
                  <thead>
                    <tr>
                      <th scope="col">Distance</th>
                      {/* L'ordre choisi par Alex (allure ou temps total d'abord) vaut ici aussi. */}
                      <th scope="col">{settings.timeDisplay === "pace" ? "Allure prévue" : "Temps prévu"}</th>
                      <th scope="col">{settings.timeDisplay === "pace" ? "Temps" : "Allure"}</th>
                      <th scope="col">Fiabilité</th>
                    </tr>
                  </thead>
                  <tbody>
                    {forecasts.rows.map((f) => (
                      <tr key={f.id}>
                        <th scope="row">{f.label}</th>
                        <td className="num">
                          <b>{formatRaceTarget(f.meters, f.seconds, settings.timeDisplay).main}</b>
                        </td>
                        <td className="num">{formatRaceTarget(f.meters, f.seconds, settings.timeDisplay).other}</td>
                        <td>{f.reliable ? "Bonne" : "Ordre de grandeur"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <p className="tiny soft">
                  Calculé à partir de ta{" "}
                  <span className="inline-links">
                    <Link href={`/sport/seances/${forecasts.reference.itemId}/fiche`}>sortie du {formatDay(forecasts.reference.day)}</Link>
                  </span>{" "}
                  ({formatDistance(forecasts.reference.distanceM)} :{" "}
                  {raceTimeText(forecasts.reference.distanceM, forecasts.reference.durationSeconds, settings.timeDisplay)}), la meilleure
                  des {FORECAST_WINDOW_DAYS} derniers jours, par la formule de Riegel. SYLAS ne connaît que la durée totale d&apos;une
                  sortie : si tu ne cours jamais à fond, tes vrais temps seront meilleurs. Au-delà de 2,5 fois la distance de référence,
                  c&apos;est un ordre de grandeur.
                </p>
              </div>
            )}
          </Panel>
          <Panel id="meilleurs" title="Meilleurs temps" span={12}>
            <BestEfforts efforts={efforts} display={settings.timeDisplay} />
          </Panel>
        </>
      )}
      {view === "modeles" && (
        <Panel id="sorties" title="Modèles de sortie" span={12} aside={<Link href="/sport/planifier?section=course">Planifier</Link>}>
          <RunTemplatesEditor templates={templates} />
        </Panel>
      )}
      {view === "objectifs" && (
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
      )}
    </SportSectionView>
  );
}

/** Le meilleur temps par distance, chacun relié à la sortie qui l'a fait. */
const metersOf = (id: RunDistanceId) => RUN_DISTANCES.find((d) => d.id === id)!.meters;

function BestEfforts({ efforts, display }: { efforts: ReturnType<typeof bestEfforts>; display: "pace" | "total" }) {
  if (efforts.length === 0)
    return (
      <Empty>
        Aucune sortie de 5 km, 10 km, semi ou marathon pour l&apos;instant. Un meilleur temps est celui d&apos;une sortie entière.
      </Empty>
    );
  return (
    <ul className="list" aria-label="Meilleurs temps par distance">
      {efforts.map((e) => (
        <li key={e.id} className="row" style={{ flexWrap: "wrap", gap: 8 }}>
          <span>
            <b>{e.label}</b> <span className="mono">{raceTimeText(metersOf(e.id), e.seconds, display)}</span>
          </span>
          <span className="inline-links tiny">
            <Link href={`/sport/seances/${e.itemId}/fiche`}>sortie du {formatDay(e.day)}</Link>
          </span>
        </li>
      ))}
    </ul>
  );
}
