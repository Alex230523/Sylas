import Link from "@/components/link";
import { formatDay } from "@/components/format";
import { AddMenu } from "@/components/add-menu";
import { Empty, Panel } from "@/components/hud";
import { PlaceActions, PlaceForm, PlacePresenceActions } from "@/components/memory/place-forms";
import { localDate } from "@/lib/time";
import { countriesByName, countryName } from "@/domains/travel/countries";
import { PLACE_KIND_LABELS } from "@/domains/travel/format";
import { listPlaces, type Place } from "@/domains/travel/places";
import { getPool } from "@/server/runtime";
import { requireOwnerPage } from "@/server/session";

export const metadata = { title: "Lieux" };

const SOURCE_LABELS = {
  manual: "saisi",
  immich: "photos",
  booking: "réservation",
  rides: "trajets",
  pin_traveler: "Pin Traveler",
} as const;

const PRESENCE_LABELS = { to_confirm: "À confirmer", confirmed: "Visité, sans date", wishlist: "Souhait" } as const;

/**
 * Lieux (lot 6) : ceux tirés des photos d'Immich, des étapes et des
 * réservations, et ceux saisis à la main. Corriger un lieu (nom, pays,
 * coordonnées) corrige la carte ; le retirer l'enlève des itinéraires.
 */
export default async function PlacesPage() {
  await requireOwnerPage();
  const pool = getPool();
  const today = localDate();
  const places = await listPlaces(pool);
  const countries = countriesByName();
  const byCountry = new Map<string, Place[]>();
  for (const place of places) {
    const key = place.countryCode ?? "";
    byCountry.set(key, [...(byCountry.get(key) ?? []), place]);
  }
  const groups = [...byCountry.entries()].sort(([a], [b]) => (a ? countryName(a) : "~").localeCompare(b ? countryName(b) : "~", "fr"));

  return (
    <div className="stack">
      <div className="row" style={{ alignItems: "flex-end", flexWrap: "wrap" }}>
        <div>
          <h1 className="page-title">Lieux</h1>
          <p className="page-intro">
            Les villes et les endroits de tes voyages. Ajoute un lieu ancien avec son jour de visite pour qu&apos;il compte sur la carte.
          </p>
        </div>
        <AddMenu
          entries={[
            {
              id: "ajouter",
              label: "Ajouter un lieu",
              title: "Ajouter un lieu",
              wide: true,
              content: <PlaceForm countries={countries} today={today} />,
            },
          ]}
        />
      </div>
      <div className="g">
        {places.length === 0 && (
          <Panel id="vide" title="Lieux" span={12}>
            <Empty>Aucun lieu pour l&apos;instant.</Empty>
          </Panel>
        )}
        {groups.map(([code, list]) => (
          <Panel
            key={code || "sans-pays"}
            id={`pays-${code || "aucun"}`}
            title={code ? countryName(code) : "Sans pays"}
            aside={<b>{list.length}</b>}
            span={6}
          >
            <ul className="list" style={{ gap: 10 }}>
              {list.map((p) => (
                <li key={p.id} id={`lieu-${p.id}`} className="stack" style={{ gap: 2 }}>
                  <div className="row" style={{ flexWrap: "wrap" }}>
                    <span>
                      <Link href={`/voyages/lieux/${p.id}`}>{p.name}</Link>
                      {p.favorite && (
                        <span title="Favori">
                          {" "}
                          <span aria-hidden="true">★</span>
                          <span className="sr">favori</span>
                        </span>
                      )}
                      <span className="tiny soft">
                        {" "}
                        · {PLACE_KIND_LABELS[p.kind]} · {SOURCE_LABELS[p.source]}
                      </span>
                    </span>
                    <span className="mono tiny">
                      {p.firstVisitedOn ? formatDay(p.firstVisitedOn) : p.presence ? PRESENCE_LABELS[p.presence] : "Prévu"}
                    </span>
                  </div>
                  {p.presence && !p.firstVisitedOn && <PlacePresenceActions id={p.id} name={p.name} presence={p.presence} />}
                  {p.latitude === null && (
                    <p className="tiny soft" style={{ margin: 0 }}>
                      Sans coordonnées : pas de pin sur la carte.
                    </p>
                  )}
                  <PlaceActions
                    place={{
                      id: p.id,
                      name: p.name,
                      kind: p.kind,
                      city: p.city,
                      countryCode: p.countryCode,
                      latitude: p.latitude,
                      longitude: p.longitude,
                    }}
                    countries={countries}
                  />
                </li>
              ))}
            </ul>
          </Panel>
        ))}
      </div>
    </div>
  );
}
