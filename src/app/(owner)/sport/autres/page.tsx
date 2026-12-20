import { Panel } from "@/components/hud";
import { SportSectionView } from "@/components/sport/section-view";
import { localDate } from "@/lib/time";
import { formatDuration, sportLabel } from "@/domains/sport/format";
import { parsePeriod } from "@/domains/sport/overview";
import { sectionData } from "@/domains/sport/sections";
import { getPool } from "@/server/runtime";
import { requireOwnerPage } from "@/server/session";

export const metadata = { title: "Sport — autres" };

/** Autres (plan unique 39) : vélo, marche, natation, sports collectifs… tout ce qui n'est ni salle, ni course, ni trek. */
export default async function OtherSportsPage({ searchParams }: { searchParams: Promise<{ periode?: string }> }) {
  await requireOwnerPage();
  const pool = getPool();
  const today = localDate();
  const period = parsePeriod((await searchParams).periode);
  const data = await sectionData(pool, "autres", period, today);
  const bySport = [...new Set(data.workouts.map((w) => w.sport))].map((sport) => {
    const list = data.workouts.filter((w) => w.sport === sport);
    return { sport, count: list.length, seconds: list.reduce((s, w) => s + (w.durationSeconds ?? 0), 0) };
  });
  return (
    <SportSectionView
      title="Autres sports"
      intro="Vélo, marche, natation, sports collectifs et le reste : tout ce qui n'est ni la salle, ni la course, ni un trek."
      base="/sport/autres"
      overview={data.overview}
      workouts={data.workouts}
      showPlan={false}
    >
      {bySport.length > 0 && (
        <Panel id="par-sport" title="Par sport" span={12}>
          <ul className="list">
            {bySport.map((s) => (
              <li key={s.sport} className="cluster">
                <b>{sportLabel(s.sport)}</b>
                <span className="tiny muted">
                  {s.count} séance{s.count > 1 ? "s" : ""} · {formatDuration(s.seconds)}
                </span>
              </li>
            ))}
          </ul>
        </Panel>
      )}
    </SportSectionView>
  );
}
