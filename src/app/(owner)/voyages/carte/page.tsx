import Link from "next/link";
import { formatDay } from "@/components/format";
import { Empty, Panel } from "@/components/hud";
import { TravelTabs } from "@/components/memory/tabs";
import { WorldMap, type MapPinView } from "@/components/memory/world-map";
import { mapDirectory } from "@/lib/env";
import { localDate } from "@/lib/time";
import { countryName } from "@/domains/travel/countries";
import { mapData } from "@/domains/travel/map";
import { baseMapStatus } from "@/domains/travel/map-files";
import { getPool } from "@/server/runtime";
import { requireOwnerPage } from "@/server/session";

export const metadata = { title: "Carte" };

/**
 * Grande carte (lot 6, ADR 0030) : un pin par lieu visité, un pin creux par
 * lieu prévu. Le fond de carte est sur le NAS ; s'il n'y est pas encore, la
 * page le dit et garde la liste des lieux (l'équivalent texte de la carte).
 */
export default async function MapPage() {
  await requireOwnerPage();
  const pool = getPool();
  const today = localDate();
  const [map, base] = await Promise.all([mapData(pool, today), baseMapStatus(mapDirectory())]);
  const pins: MapPinView[] = map.pins.map((p) => ({
    id: p.id,
    name: p.name,
    latitude: p.latitude,
    longitude: p.longitude,
    visited: p.visited,
    detail: [
      p.countryCode ? countryName(p.countryCode) : null,
      p.visited && p.firstVisitedOn
        ? p.lastVisitedOn && p.lastVisitedOn !== p.firstVisitedOn
          ? `du ${formatDay(p.firstVisitedOn)} au ${formatDay(p.lastVisitedOn)}`
          : `le ${formatDay(p.firstVisitedOn)}`
        : "prévu",
    ]
      .filter(Boolean)
      .join(" · "),
    href: p.trips[0] ? `/voyages/${p.trips[0].id}` : `/voyages/lieux#lieu-${p.id}`,
  }));
  const visited = map.pins.filter((p) => p.visited);
  const planned = map.pins.filter((p) => !p.visited);

  return (
    <div className="stack">
      <div>
        <h1 className="page-title">Carte</h1>
        <p className="page-intro">
          Un pin par lieu où tu es allé, posé par les photos d&apos;Immich, les étapes des voyages et tes propres lieux. Les pins creux sont
          les lieux prévus.
        </p>
      </div>
      <TravelTabs current="/voyages/carte" />
      {base.installed ? (
        <WorldMap pins={pins} />
      ) : (
        <p className="alert" data-tone="warning">
          La carte hors ligne n&apos;est pas encore posée sur le NAS (fond de carte, polices et icônes dans le dossier de la carte) : suis
          le runbook « Carte sur le NAS ». En attendant, voici la liste des lieux.
        </p>
      )}
      <div className="g">
        <Panel id="pays" title="Pays visités" aside={<b>{map.countries.length}</b>} span={4}>
          {map.countries.length === 0 ? (
            <Empty>Aucun pays encore : un voyage passé, ses photos ou un lieu saisi en ajoutent.</Empty>
          ) : (
            <ul className="list" style={{ gap: 6 }}>
              {map.countries.map((c) => (
                <li key={c.code} className="row">
                  <span>{countryName(c.code)}</span>
                  <span className="mono tiny">
                    {c.firstVisitedOn.slice(0, 4)} · {c.places} lieu{c.places > 1 ? "x" : ""}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Panel>
        <Panel id="lieux-visites" title="Lieux visités" aside={<b>{visited.length}</b>} span={8}>
          {visited.length === 0 ? (
            <Empty>Aucun lieu avec des coordonnées pour l&apos;instant.</Empty>
          ) : (
            <div className="table-wrap">
              <table className="table">
                <caption className="sr">Lieux visités, du plus ancien au plus récent</caption>
                <thead>
                  <tr>
                    <th scope="col">Lieu</th>
                    <th scope="col">Pays</th>
                    <th scope="col">Visite</th>
                    <th scope="col">Voyage</th>
                  </tr>
                </thead>
                <tbody>
                  {visited.map((p) => (
                    <tr key={p.id}>
                      <td>{p.name}</td>
                      <td>{p.countryCode ? countryName(p.countryCode) : "—"}</td>
                      <td className="mono tiny">{p.firstVisitedOn ? formatDay(p.firstVisitedOn) : "—"}</td>
                      <td>{p.trips[0] ? <Link href={`/voyages/${p.trips[0].id}`}>{p.trips[0].title}</Link> : "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Panel>
        {planned.length > 0 && (
          <Panel id="lieux-prevus" title="Lieux prévus" aside={<b>{planned.length}</b>} span={12}>
            <ul className="list" style={{ gap: 6 }}>
              {planned.map((p) => (
                <li key={p.id} className="row">
                  <span>{p.name}</span>
                  {p.trips[0] && <Link href={`/voyages/${p.trips[0].id}`}>{p.trips[0].title}</Link>}
                </li>
              ))}
            </ul>
          </Panel>
        )}
      </div>
    </div>
  );
}
