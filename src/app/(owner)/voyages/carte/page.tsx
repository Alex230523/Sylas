import type { CSSProperties } from "react";
import Link from "@/components/link";
import { formatDay } from "@/components/format";
import { Empty, Panel } from "@/components/hud";
import { WorldMap, type MapPinView } from "@/components/memory/world-map";
import { MapColorsForm } from "@/components/travel/map-colors-form";
import { AtlasMap } from "@/components/travel/atlas-map";
import { mapDirectory } from "@/lib/env";
import { localDate } from "@/lib/time";
import { countryName } from "@/domains/travel/countries";
import { PLACE_KIND_LABELS } from "@/domains/travel/format";
import { MAP_STATUS_LABELS, mapData } from "@/domains/travel/map";
import { getMapColors } from "@/domains/travel/map-colors";
import { mapColorStyle } from "@/domains/travel/map-palette";
import {
  countriesOfPins,
  filterPins,
  mapFilterActive,
  mapFilterChoices,
  mapFilterQuery,
  parseMapFilter,
} from "@/domains/travel/map-filter";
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
 *
 * Atlas, lot 9 : filtres par année, pays, sorte et statut, et vue globe. Le
 * filtre est dans l'adresse (`?annee=2025&pays=MA&vue=globe`) : il s'applique
 * à la carte ET aux listes, sans JavaScript, et se garde au rechargement.
 */
const MAP_LAYER_FROM = 200;

/** Les liaisons estimées des voyages commencés : entre étapes situées, dans l'ordre. */
async function routesOf(pool: ReturnType<typeof getPool>, today: string, year: number | null) {
  const facts = await loadAtlasFacts(pool);
  const places = new Map(facts.places.map((p) => [p.id, p]));
  return facts.trips
    .filter((t) => t.startsOn && t.startsOn <= today)
    .filter((t) => year === null || Number(t.startsOn!.slice(0, 4)) === year || Number((t.endsOn ?? t.startsOn!).slice(0, 4)) === year)
    .map((t) => ({ id: t.id, title: t.title, coordinates: tripRoute(t, places) }))
    .filter((r) => r.coordinates.length >= 2);
}

export default async function MapPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireOwnerPage();
  const pool = getPool();
  const today = localDate();
  const [all, base, params, colors] = await Promise.all([
    mapData(pool, today),
    baseMapStatus(mapDirectory()),
    searchParams,
    getMapColors(pool),
  ]);
  // Les couleurs réglées par Alex : posées une fois ici, lues par la carte, sa légende et les repères.
  const colorStyle = mapColorStyle(colors) as CSSProperties;
  const colorsKey = Object.values(colors).join("-");
  const filter = parseMapFilter(params);
  const filtered = mapFilterActive(filter);
  const choices = mapFilterChoices(all.pins);
  const shown = filterPins(all.pins, filter);
  const map = { pins: shown, atlasCountries: filtered ? countriesOfPins(shown) : all.atlasCountries };
  // Les liaisons relient des étapes : avec un filtre de pays, de sorte ou de statut, elles pointeraient vers des lieux cachés.
  const withRoutes = filter.country === null && filter.kind === null && filter.statuses.length === 0 && !filter.favorites;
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
    favorite: p.favorite === true,
  }));
  const visited = map.pins.filter((p) => p.status === "visited" || p.status === "confirmed");
  const planned = map.pins.filter((p) => p.status === "planned");
  const toConfirm = map.pins.filter((p) => p.status === "to_confirm");
  const wishes = map.pins.filter((p) => p.status === "wishlist");

  return (
    <div className="stack" style={colorStyle}>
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
      <form method="get" className="cluster" aria-label="Filtrer la carte" style={{ alignItems: "flex-end" }}>
        <label className="field">
          <span>Année</span>
          <select className="select" name="annee" defaultValue={filter.year ?? ""}>
            <option value="">Toutes</option>
            {choices.years.map((y) => (
              <option key={y} value={y}>
                {y}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>Pays</span>
          <select className="select" name="pays" defaultValue={filter.country ?? ""}>
            <option value="">Tous</option>
            {choices.countries
              .map((code) => ({ code, name: countryName(code) }))
              .sort((a, b) => a.name.localeCompare(b.name, "fr"))
              .map((c) => (
                <option key={c.code} value={c.code}>
                  {c.name}
                </option>
              ))}
          </select>
        </label>
        <label className="field">
          <span>Sorte</span>
          <select className="select" name="sorte" defaultValue={filter.kind ?? ""}>
            <option value="">Toutes</option>
            {choices.kinds.map((k) => (
              <option key={k} value={k}>
                {PLACE_KIND_LABELS[k]}
              </option>
            ))}
          </select>
        </label>
        <fieldset className="cluster" style={{ border: 0, padding: 0, margin: 0 }}>
          <legend className="tiny soft">Statut (aucun coché : tous)</legend>
          {choices.statuses.map((s) => (
            <label key={s} className="row" style={{ justifyContent: "flex-start", gap: 6, minHeight: 44 }}>
              <input type="checkbox" name="statut" value={s} defaultChecked={filter.statuses.includes(s)} /> {MAP_STATUS_LABELS[s]}
            </label>
          ))}
        </fieldset>
        {(filter.favorites || all.pins.some((p) => p.favorite)) && (
          <label className="row" style={{ justifyContent: "flex-start", gap: 6, minHeight: 44 }}>
            <input type="checkbox" name="favoris" value="1" defaultChecked={filter.favorites} /> Favoris seulement
          </label>
        )}
        <label className="field">
          <span>Vue</span>
          <select className="select" name="vue" defaultValue={filter.globe ? "globe" : ""}>
            <option value="">À plat</option>
            <option value="globe">Globe</option>
          </select>
        </label>
        <button type="submit" className="btn">
          Afficher
        </button>
        {filtered && (
          <Link className="btn" href={mapFilterQuery({ ...filter, year: null, country: null, kind: null, statuses: [], favorites: false })}>
            Tout afficher
          </Link>
        )}
      </form>
      <p id="carte-compte" role="status" className="tiny soft" style={{ margin: 0 }}>
        {filtered
          ? `${shown.length} lieu${shown.length > 1 ? "x" : ""} sur ${all.pins.length} avec ce filtre.${
              filter.year !== null ? " Année : lieux dont la première ou la dernière visite datée y tombe." : ""
            }`
          : `${all.pins.length} lieu${all.pins.length > 1 ? "x" : ""} sur la carte.`}
      </p>
      {base.installed ? (
        // Beaucoup de lieux, ou deux lieux qui se toucheraient (cibles de 24 px) : les lieux deviennent une couche groupée.
        // Le globe n'existe que sur cette couche.
        filter.globe || map.pins.length > MAP_LAYER_FROM || pinsWouldOverlap(map.pins) ? (
          <AtlasMap
            // Les couleurs sont lues au montage de la carte : un nouveau réglage la remonte.
            key={colorsKey}
            label="Carte des lieux visités et prévus"
            globe={filter.globe}
            refit
            points={map.pins.map((p, index) => ({
              id: p.id,
              name: p.name,
              latitude: p.latitude,
              longitude: p.longitude,
              status: p.status,
              detail: pins[index]!.detail,
              href: `/voyages/lieux/${p.id}`,
              favorite: p.favorite === true,
            }))}
            routes={withRoutes ? await routesOf(pool, today, filter.year) : []}
          />
        ) : (
          <>
            <WorldMap pins={pins} />
            {pins.some((p) => p.favorite) && (
              <p className="tiny soft" style={{ margin: 0 }}>
                <span className="atlas-key" data-status="favorite" aria-hidden="true" /> Un anneau autour d&apos;un repère : un de tes
                favoris.
              </p>
            )}
          </>
        )
      ) : (
        <p className="alert" data-tone="warning">
          Le fond de carte n&apos;est pas encore posé sur ta machine (un fichier, des polices et des icônes).{" "}
          <Link href="/reglages/carte">Installation guidée</Link> : la page te dit ce qui manque et quoi faire. En attendant, voici la liste
          des lieux ; les filtres marchent déjà.
        </p>
      )}
      <div className="g">
        <Panel id="pays" title="Pays visités" aside={<b>{map.atlasCountries.length}</b>} span={4}>
          {map.atlasCountries.length === 0 ? (
            <Empty>
              {filtered ? "Aucun pays avec ce filtre." : "Aucun pays encore : un voyage passé, ses photos ou un lieu saisi en ajoutent."}
            </Empty>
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
            <Empty>{filtered ? "Aucun lieu visité avec ce filtre." : "Aucun lieu avec des coordonnées pour l'instant."}</Empty>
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
                        {p.favorite && (
                          <span title="Favori">
                            {" "}
                            <span aria-hidden="true">★</span>
                            <span className="sr">favori</span>
                          </span>
                        )}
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
                  {p.favorite && (
                    <span title="Favori">
                      {" "}
                      <span aria-hidden="true">★</span>
                      <span className="sr">favori</span>
                    </span>
                  )}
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
        <Panel id="couleurs" title="Couleurs de la carte" span={12}>
          {/* Pas de clé ici : remonter le formulaire à chaque enregistrement effacerait son message de confirmation. */}
          <MapColorsForm colors={colors} labels={MAP_STATUS_LABELS} />
        </Panel>
      </div>
    </div>
  );
}
