import Link from "@/components/link";
import { ContactsMapView } from "@/components/crm/contacts-map";
import { Panel } from "@/components/hud";
import { contactsMap, type MapFilter } from "@/domains/crm/geography";
import { baseMapStatus } from "@/domains/travel/map-files";
import { mapDirectory } from "@/lib/env";
import { getPool } from "@/server/runtime";
import { requireOwnerPage } from "@/server/session";

export const metadata = { title: "Carte des contacts" };
export const dynamic = "force-dynamic";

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
  const [map, base] = await Promise.all([contactsMap(pool, filter), baseMapStatus(mapDirectory())]);
  const placed = map.countries.reduce((n, c) => n + c.cities.filter((city) => city.position).length, 0);
  const cities = map.countries.reduce((n, c) => n + c.cities.length, 0);

  return (
    <div className="stack">
      <div>
        <p className="mono tiny muted">
          <Link href="/contacts">Contacts</Link> / carte
        </p>
        <h1 className="page-title">Carte des contacts</h1>
        <p className="page-intro">
          Les adresses actuelles du carnet, par pays puis par ville. Rien n&apos;est envoyé à un service de cartes ; une ville a un point
          sur la carte quand SYLAS la connaît déjà (lieux de Voyages).
        </p>
      </div>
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
      <Panel id="contacts-par-lieu" title="Par pays et par ville" aside={<b>{map.total}</b>} span={12}>
        <p className="tiny muted" style={{ marginBottom: 8 }}>
          {map.total} {map.total > 1 ? "personnes" : "personne"} · {cities} {cities > 1 ? "villes" : "ville"} ·{" "}
          {placed > 0 ? `${placed} sur la carte, à la précision de la ville` : "aucune ville encore connue de SYLAS pour la carte"}.
        </p>
        <ContactsMapView map={map} mapReady={base.installed} />
      </Panel>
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
