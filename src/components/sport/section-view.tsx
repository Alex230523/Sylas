import Link from "@/components/link";
import type { ReactNode } from "react";
import { formatDayYear } from "@/components/format";
import { Empty, Panel } from "@/components/hud";
import { formatDistance, formatDuration, sportLabel, type Sport } from "@/domains/sport/format";
import type { Overview } from "@/domains/sport/overview";
import { OverviewPanel } from "./overview-panel";

export type SectionWorkout = {
  id: string;
  title: string;
  sport: Sport;
  day: string;
  durationSeconds: number | null;
  distanceM: number | null;
  elevationGainM: number | null;
};

/**
 * Plan unique 39 : une section de Sport (Salle, Course, Autres) — l'aperçu de
 * ses seules séances, leur liste, et ce qui lui est propre (passé en enfants).
 */
export function SportSectionView({
  title,
  intro,
  base,
  overview,
  workouts,
  showPlan,
  actions,
  children,
}: {
  title: string;
  intro: string;
  base: string;
  overview: Overview;
  workouts: SectionWorkout[];
  showPlan: boolean;
  /** Liens propres à la section, à gauche de « Toutes les séances » (Course : « Importer des courses »). */
  actions?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <div className="stack">
      <div className="row" style={{ alignItems: "flex-end", flexWrap: "wrap" }}>
        <div>
          <h1 className="page-title">{title}</h1>
          <p className="page-intro">{intro}</p>
        </div>
        <div className="cluster">
          {actions}
          <Link className="lnk" href="/sport/seances">
            Toutes les séances →
          </Link>
        </div>
      </div>
      <div className="g">
        <Panel id="apercu" title="Aperçu" span={12} aside={<span className="tiny">{overview.period} derniers jours</span>}>
          <OverviewPanel overview={overview} base={base} showPlan={showPlan} showSections={false} />
        </Panel>
        {children}
        <Panel id="seances" title="Séances" span={12} aside={<b>{workouts.length}</b>}>
          {workouts.length === 0 ? (
            <Empty>Aucune séance sur cette période.</Empty>
          ) : (
            <ul className="list" aria-label={`Séances — ${title}`}>
              {workouts.map((w) => (
                <li key={w.id} className="row" style={{ flexWrap: "wrap", gap: 8 }}>
                  {/* Le lien est suivi de texte dans la même ligne : souligné, comme dans une phrase (axe, link-in-text-block). */}
                  <span className="inline-links">
                    <Link href={`/sport/seances/${w.id}`}>{w.title}</Link>{" "}
                    <span className="tiny muted">
                      {sportLabel(w.sport)} · {formatDayYear(w.day)}
                    </span>
                  </span>
                  <span className="mono tiny">
                    {formatDuration(w.durationSeconds)}
                    {w.distanceM ? ` · ${formatDistance(w.distanceM)}` : ""}
                    {w.elevationGainM ? ` · ${w.elevationGainM} m D+` : ""}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>
    </div>
  );
}
