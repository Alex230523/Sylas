import Link from "next/link";
import { formatDay } from "@/components/format";
import { Empty, Panel } from "@/components/hud";
import { WorldMap, type MapPinView } from "@/components/memory/world-map";
import { AtlasMap } from "@/components/travel/atlas-map";
import { mapDirectory } from "@/lib/env";
import { localDate } from "@/lib/time";
import { countryName } from "@/domains/travel/countries";
import { MAP_STATUS_LABELS, mapData } from "@/domains/travel/map";
import { baseMapStatus } from "@/domains/travel/map-files";
import { loadAtlasFacts } from "@/domains/travel/atlas";
import { pinsWouldOverlap } from "@/domains/travel/geo";
import { tripRoute } from "@/domains/travel/stats";
import { getPool } from "@/server/runtime";
import { requireOwnerPage } from "@/server/session";

export const metadata = { title: "Carte" };

/**
 * Grande carte (lot 6, ADR 0030) : un pin par lieu visité, un pin creux par
 * lieu prévu. Le fond de carte est sur le NAS ; s'il n'y est pas encore, la
 * page le dit et garde la liste des lieux (l'équivalent texte de la carte).
 */
const MAP_LAYER_FROM = 200;

/** Les liaisons estimées des voyages commencés : entre étapes situées, dans l'ordre. */
async function routesOf(pool: ReturnType<typeof getPool>, today: string) {
  const facts = await loadAtlasFacts(pool);
  const places = new Map(facts.places.map((p) => [p.id, p]));
  return facts.trips
    .filter((t) => t.startsOn && t.startsOn <= today)
    .map((t) => ({ id: t.id, title: t.title, coordinates: tripRoute(t, places) }))
    .filter((r) => r.coordinates.length >= 2);
}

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
    status: p.status === "to_confirm" || p.status === "wishlist" || p.status === "confirmed" ? p.status : undefined,
    statusLabel: p.status === "visited" ? undefined : MAP_STATUS_LABELS[p.status],
    detail: [
      p.countryCode ? countryName(p.countryCode) : null,
      p.visited && p.firstVisitedOn
        ? p.lastVisitedOn && p.lastVisitedOn !== p.firstVisitedOn
          ? `du ${formatDay(p.firstVisitedOn)} au ${formatDay(p.lastVisitedOn)}`
          : `le ${formatDay(p.firstVisitedOn)}`
        : MAP_STATUS_LABELS[p.status],
    ]
      .filter(Boolean)
      .join(" · "),
    href: p.trips[0] ? `/voyages/${p.trips[0].id}` : `/voyages/lieux/${p.id}`,
  }));
  const visited = map.pins.filter((p) => p.status === "visited" || p.status === "confirmed");
  const planned = map.pins.filter((p) => p.status === "planned");
  const toConfirm = map.pins.filter((p) => p.status === "to_confirm");
  const wishes = map.pins.filter((p) => p.status === "wishlist");

  return (
    <div className="stack">
      <div>
        <h1 className="page-title">Carte</h1>
        <p className="page-intro">
          Un repère par lieu où tu es allé, posé par tes exports Pin Traveler, les photos d&apos;Immich, les étapes des voyages et tes
          propres lieux. Visités, prévus, à confirmer et souhaits se distinguent sur la carte ; quand les lieux se touchent, ils se
          regroupent sous leur nombre.
        </p>
      </div>
      <div className="row" style={{ justifyContent: "flex-start", gap: 8, flexWrap: "wrap" }}>
        <Link className="btn primary" href="/voyages/imports">
          Importer
        </Link>
        {toConfirm.length > 0 && (
          <span className="tiny soft">
            {toConfirm.length} lieu{toConfirm.length > 1 ? "x" : ""} à confirmer : coche « confirmer comme visités » dans un import, ou
            confirme-les un par un dans <Link href="/voyages/lieux">Lieux</Link>.
          </span>
        )}
      </div>
      {base.installed ? (
        // Beaucoup de lieux, ou deux lieux qui se toucheraient (cibles de 24 px) : les lieux deviennent une couche groupée.
        map.pins.length > MAP_LAYER_FROM || pinsWouldOverlap(map.pins) ? (
          <AtlasMap
            label="Carte des lieux visités et prévus"
            points={map.pins.map((p, index) => ({
              id: p.id,
              name: p.name,
              latitude: p.latitude,
              longitude: p.longitude,
              status: p.status,
              detail: pins[index]!.detail,
              href: `/voyages/lieux/${p.id}`,
            }))}
            routes={await routesOf(pool, today)}
          />
        ) : (
          <WorldMap pins={pins} />
        )
      ) : (
        <p className="alert" data-tone="warning">
          La carte hors ligne n&apos;est pas encore posée sur le NAS (fond de carte, polices et icônes dans le dossier de la carte) : suis
          le runbook « Carte sur le NAS ». En attendant, voici la liste des lieux.
        </p>
      )}
      <div className="g">
        <Panel id="pays" title="Pays visités" aside={<b>{map.atlasCountries.length}</b>} span={4}>
          {map.atlasCountries.length === 0 ? (
            <Empty>Aucun pays encore : un voyage passé, ses photos ou un lieu saisi en ajoutent.</Empty>
          ) : (
            <ul className="list" style={{ gap: 6 }}>
              {map.atlasCountries.map((c) => (
                <li key={c.code} className="row">
                  <span>{countryName(c.code)}</span>
                  <span className="mono tiny">
                    {c.firstVisitedOn ? c.firstVisitedOn.slice(0, 4) : "sans date"} · {c.places} lieu{c.places > 1 ? "x" : ""}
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
                      <td>
                        <Link href={`/voyages/lieux/${p.id}`}>{p.name}</Link>
                      </td>
                      <td>{p.countryCode ? countryName(p.countryCode) : "—"}</td>
                      <td className="mono tiny">{p.visited && p.firstVisitedOn ? formatDay(p.firstVisitedOn) : "sans date"}</td>
                      <td>{p.trips[0] ? <Link href={`/voyages/${p.trips[0].id}`}>{p.trips[0].title}</Link> : "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Panel>
        {toConfirm.length > 0 && (
          <Panel id="lieux-a-confirmer" title="À confirmer" aside={<b>{toConfirm.length}</b>} span={12}>
            <p className="tiny soft">Épingles importées sans visite datée : ni comptées comme visitées, ni cachées.</p>
            <ul className="list" style={{ gap: 4, columns: "16rem" }}>
              {toConfirm.map((p) => (
                <li key={p.id}>
                  <Link href={`/voyages/lieux/${p.id}`}>{p.name}</Link>
                  <span className="tiny soft"> · {p.countryCode ? countryName(p.countryCode) : "sans pays"}</span>
                </li>
              ))}
            </ul>
          </Panel>
        )}
        {wishes.length > 0 && (
          <Panel id="souhaits" title="Liste de souhaits" aside={<b>{wishes.length}</b>} span={12}>
            <ul className="list" style={{ gap: 4, columns: "16rem" }}>
              {wishes.map((p) => (
                <li key={p.id}>
                  {p.name}
                  <span className="tiny soft"> · {p.countryCode ? countryName(p.countryCode) : "sans pays"}</span>
                </li>
              ))}
            </ul>
          </Panel>
        )}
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
