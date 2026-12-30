import Link from "@/components/link";
import { ContactsMapView, type TripNearby } from "@/components/crm/contacts-map";
import { MapHeader } from "@/components/crm/map-tabs";
import { Panel } from "@/components/hud";
import { contactsForDestinations, contactsMap, topCities, type MapFilter } from "@/domains/crm/geography";
import { destinationPlace } from "@/domains/travel/countries";
import { formatDateRange } from "@/domains/travel/format";
import { listTrips } from "@/domains/travel/trips";
import { isModuleEnabled } from "@/lib/modules/settings";
import { localDate } from "@/lib/time";
import { baseMapStatus } from "@/domains/travel/map-files";
import { mapDirectory } from "@/lib/env";
import { getPool } from "@/server/runtime";
import { requireOwnerPage } from "@/server/session";

export const metadata = { title: "Ma carte" };
export const dynamic = "force-dynamic";

/**
 * Le prochain voyage (en cours ou à venir) dont la ville de destination abrite quelqu'un du carnet. Même ville
 * seulement : « même pays » en dirait trop peu. Module Voyages éteint : rien n'en est lu.
 */
async function nextTripNearby(pool: ReturnType<typeof getPool>): Promise<TripNearby | null> {
  if (!(await isModuleEnabled(pool, "voyages"))) return null;
  const trips = (await listTrips(pool, localDate()))
    .filter((t) => (t.status === "ongoing" || t.status === "upcoming") && t.destination)
    .sort((a, b) => (a.startsOn ?? "9999").localeCompare(b.startsOn ?? "9999"));
  for (const t of trips.slice(0, 5)) {
    const place = destinationPlace(t.destination!);
    if (!place.city) continue;
    const contacts = (await contactsForDestinations(pool, [place])).filter((c) => c.strength === "ville");
    if (contacts.length)
      return {
        id: t.id,
        title: t.title,
        when: t.startsOn && t.endsOn ? formatDateRange(t.startsOn, t.endsOn) : null,
        place: place.city,
        contacts: contacts.map((c) => ({ id: c.id, name: c.name })),
      };
  }
  return null;
}

const FILTERS: { id: MapFilter; label: string }[] = [
  { id: "tout", label: "Toutes les adresses" },
  { id: "perso", label: "Personnelles" },
  { id: "travail", label: "Professionnelles" },
];

/**
 * Communication V7, étape 09A (C9) : la carte générale de Contacts. Adresses actuelles seulement, regroupées par
 * pays puis par ville ; une personne n'est comptée qu'une fois par secteur. Aucune donnée ne part chez un
 * fournisseur de cartes : le fond est sur le NAS, et seules les villes déjà connues de SYLAS ont un point.
 */
export default async function ContactsMapPage({ searchParams }: { searchParams: Promise<{ filtre?: string }> }) {
  await requireOwnerPage();
  const { filtre } = await searchParams;
  const filter = FILTERS.find((f) => f.id === filtre)?.id ?? "tout";
  const pool = getPool();
  const [map, base, trip] = await Promise.all([contactsMap(pool, filter), baseMapStatus(mapDirectory()), nextTripNearby(pool)]);
  const placed = map.countries.reduce((n, c) => n + c.cities.filter((city) => city.position).length, 0);
  const cities = map.countries.reduce((n, c) => n + c.cities.length, 0);

  return (
    <div className="stack">
      <MapHeader current="lieux">
        Les adresses actuelles du carnet, par pays puis par ville. Choisis une ville pour voir qui y est, puis leurs liens. Rien n&apos;est
        envoyé à un service de cartes ; une ville a un point quand SYLAS la connaît déjà (lieux de Voyages).
      </MapHeader>
      <nav aria-label="Adresses montrées">
        <ul className="cluster" style={{ listStyle: "none", margin: 0, padding: 0 }}>
          {FILTERS.map((f) => (
            <li key={f.id}>
              <Link
                className="chip"
                href={f.id === "tout" ? "/contacts/carte" : `/contacts/carte?filtre=${f.id}`}
                aria-current={filter === f.id ? "page" : undefined}
              >
                {f.label}
              </Link>
            </li>
          ))}
        </ul>
      </nav>
      {!base.installed && (
        <p className="alert" data-tone="warning">
          La carte hors ligne n&apos;est pas posée sur cette machine : voici la liste, qui dit la même chose.
        </p>
      )}
      <ContactsMapView
        map={map}
        mapReady={base.installed}
        filter={filter}
        top={topCities(map)}
        trip={trip}
        summary={`${map.total} ${map.total > 1 ? "personnes" : "personne"} · ${cities} ${cities > 1 ? "villes" : "ville"} · ${
          placed > 0 ? `${placed} sur la carte, à la précision de la ville` : "aucune ville encore connue de SYLAS pour la carte"
        }.`}
      />
      {map.unplaced.length > 0 && (
        <Panel id="sans-lieu" title="Adresses sans ville ni pays" aside={<b>{map.unplaced.length}</b>} span={12}>
          <ul className="list" style={{ gap: 6 }}>
            {map.unplaced.map((p) => (
              <li key={p.id} className="row">
                <Link href={`/contacts/${p.id}?fiche=geographique`}>{p.name}</Link>
                <span className="tiny muted">{p.text}</span>
              </li>
            ))}
          </ul>
        </Panel>
      )}
    </div>
  );
}
