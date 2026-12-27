import type { CSSProperties } from "react";
import Link from "@/components/link";
import { formatDayYear } from "@/components/format";
import { Empty, Panel } from "@/components/hud";
import { TimelineReplay } from "@/components/travel/timeline-replay";
import { mapDirectory } from "@/lib/env";
import { localDate } from "@/lib/time";
import { getMapColors } from "@/domains/travel/map-colors";
import { mapColorStyle } from "@/domains/travel/map-palette";
import { loadAtlasFacts } from "@/domains/travel/atlas";
import { countryName } from "@/domains/travel/countries";
import { baseMapStatus } from "@/domains/travel/map-files";
import { buildTimeline, type TimelineEvent } from "@/domains/travel/stats";
import { getPool } from "@/server/runtime";
import { requireOwnerPage } from "@/server/session";

export const metadata = { title: "Chronologie" };

/**
 * Chronologie des voyages (atlas, 24/12/2026) : ce qui est daté, année par
 * année, avec une relecture ; à part, les lieux visités sans date. Rien n'est
 * placé dans une année sans date connue.
 */
export default async function TravelTimelinePage() {
  await requireOwnerPage();
  const [facts, base, colors] = await Promise.all([loadAtlasFacts(getPool()), baseMapStatus(mapDirectory()), getMapColors(getPool())]);
  const timeline = buildTimeline(facts, localDate());
  const byYear = new Map<string, TimelineEvent[]>();
  for (const event of timeline.events) byYear.set(event.from.slice(0, 4), [...(byYear.get(event.from.slice(0, 4)) ?? []), event]);
  const years = [...byYear.entries()].sort(([a], [b]) => b.localeCompare(a));

  return (
    // Les couleurs réglées sur la carte (Voyages › Carte) valent aussi pour la relecture.
    <div className="stack" style={mapColorStyle(colors) as CSSProperties}>
      <div>
        <h1 className="page-title">Chronologie</h1>
        <p className="page-intro">
          Tes déplacements datés, du plus récent au plus ancien, et leur relecture. Les lieux où tu es allé sans date connue restent à part.
        </p>
      </div>
      <div className="g">
        <Panel id="rejouer" title="Rejouer" span={12}>
          {timeline.events.length === 0 ? (
            <Empty>
              Rien de daté pour l&apos;instant : un voyage avec des dates, ou un lieu avec son jour de visite, lance la chronologie.
            </Empty>
          ) : (
            <TimelineReplay events={timeline.events} mapReady={base.installed} />
          )}
        </Panel>
        {years.map(([year, events]) => (
          <Panel key={year} id={`annee-${year}`} title={year} aside={<b>{events.length}</b>} span={12}>
            <ol className="list" style={{ gap: 8 }}>
              {events.map((event) => (
                <li key={event.id}>
                  <span className="mono tiny">
                    {event.from === event.to ? formatDayYear(event.from) : `${formatDayYear(event.from)} → ${formatDayYear(event.to)}`}
                  </span>{" "}
                  {event.tripId ? <Link href={`/voyages/${event.tripId}`}>{event.title}</Link> : event.title}
                  <span className="tiny soft">
                    {event.kind === "trip"
                      ? ` · voyage, ${event.nights} nuit${event.nights > 1 ? "s" : ""}${event.stops.length ? ` · ${event.stops.map((s) => s.name).join(", ")}` : ""}`
                      : ` · visite${event.stops[0]?.countryCode ? ` · ${countryName(event.stops[0].countryCode)}` : ""}`}
                    {event.newCountries.length > 0 &&
                      ` · première visite documentée : ${event.newCountries.map((c) => countryName(c)).join(", ")}`}
                  </span>
                </li>
              ))}
            </ol>
          </Panel>
        ))}
        <Panel id="sans-date" title="Visités, sans date" aside={<b>{timeline.undated.length}</b>} span={12}>
          {timeline.undated.length === 0 ? (
            <Empty>Aucun lieu confirmé sans date.</Empty>
          ) : (
            <>
              <p className="tiny soft">
                Tu as confirmé y être allé, sans date : ils comptent dans tes totaux, dans aucune année. Ajoute un jour de visite dans{" "}
                <Link href="/voyages/lieux">Lieux</Link> pour les faire entrer dans la chronologie.
              </p>
              <ul className="list" style={{ gap: 2, columns: "16rem" }}>
                {timeline.undated.slice(0, 600).map((p) => (
                  <li key={p.id}>
                    <Link href={`/voyages/lieux/${p.id}`}>{p.name}</Link>
                    <span className="tiny soft"> · {p.countryCode ? countryName(p.countryCode) : "sans pays"}</span>
                  </li>
                ))}
              </ul>
            </>
          )}
        </Panel>
      </div>
    </div>
  );
}
