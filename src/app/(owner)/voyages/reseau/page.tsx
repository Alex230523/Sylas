import Link from "@/components/link";
import { formatDayYear } from "@/components/format";
import { Empty, Panel } from "@/components/hud";
import { AtlasMap, type AtlasPoint } from "@/components/travel/atlas-map";
import { mapDirectory } from "@/lib/env";
import { loadAtlasFacts } from "@/domains/travel/atlas";
import { baseMapStatus } from "@/domains/travel/map-files";
import { normName } from "@/domains/travel/pin-traveler";
import { countriesByName, countryName } from "@/domains/travel/countries";
import { groupNetwork, LINK_KIND_LABELS, networkStats, travelNetwork, type LinkKind } from "@/domains/travel/network";
import { getPool } from "@/server/runtime";
import { requireOwnerPage } from "@/server/session";

export const metadata = { title: "Réseau" };

const KINDS: LinkKind[] = ["residence", "encounter", "trip"];
const KIND_TITLES: Record<LinkKind, string> = { residence: "Y habite", encounter: "Rencontré là", trip: "Voyage commun" };

/**
 * Réseau international (atlas, fonction D) : qui tu connais dans une
 * destination, où vous vous êtes rencontrés, quels voyages vous avez partagés.
 * Trois liens distincts, jamais déduits. Module Contacts éteint : rien du
 * carnet n'est lu ni affiché.
 */
export default async function TravelNetworkPage({
  searchParams,
}: {
  searchParams: Promise<{ lien?: string | string[]; cercle?: string; pays?: string; personne?: string }>;
}) {
  await requireOwnerPage();
  const network = await travelNetwork(getPool());
  const { lien, cercle, pays, personne } = await searchParams;
  const kinds = [lien ?? []].flat().filter((k): k is LinkKind => (KINDS as string[]).includes(k));
  const group = network.groups.some((g) => g.key === cercle) ? cercle! : null;
  const countryCode = pays && /^[A-Z]{2}$/.test(pays) ? pays : null;
  const personId = personne && /^[0-9a-f-]{36}$/.test(personne) ? personne : null;
  const view = groupNetwork(network, { kinds, group, countryCode, personId });
  const stats = networkStats(network);
  const person = personId ? network.links.find((l) => l.personId === personId) : null;
  const countries = countriesByName().filter((c) => network.links.some((l) => l.countryCode === c.code));
  const filtered = kinds.length > 0 || group || countryCode || personId;
  // Une ville se place seulement si Voyages la connaît avec une position : rien n'est géocodé à l'extérieur.
  const [facts, base] = network.enabled ? await Promise.all([loadAtlasFacts(getPool()), baseMapStatus(mapDirectory())]) : [null, null];
  const known = new Map<string, { latitude: number; longitude: number }>();
  for (const place of facts?.places ?? [])
    if (place.latitude !== null && place.longitude !== null && place.kind !== "country" && place.kind !== "region")
      known.set(`${place.countryCode}|${normName(place.name)}`, { latitude: place.latitude, longitude: place.longitude });
  const points: AtlasPoint[] = [];
  let unlocated = 0;
  for (const country of view.countries) {
    for (const city of country.cities) {
      const at = city.name ? known.get(`${country.code}|${normName(city.name)}`) : undefined;
      if (!at) {
        unlocated++;
        continue;
      }
      for (const kind of KINDS) {
        const people = city.people.filter((p) => p.links.some((l) => l.kind === kind)).length;
        if (!people) continue;
        points.push({
          id: `${country.code}|${city.name}|${kind}`,
          name: city.name!,
          ...at,
          status: kind,
          detail: `${people} personne${people > 1 ? "s" : ""}`,
          href: `/voyages/reseau?pays=${country.code}`,
        });
      }
    }
  }

  return (
    <div className="stack">
      <div>
        <h1 className="page-title">Réseau</h1>
        <p className="page-intro">
          Qui tu connais, pays par pays : ceux qui y habitent, ceux que tu y as rencontrés, ceux avec qui tu y as voyagé. Une personne
          rencontrée quelque part peut habiter ailleurs : les liens restent distincts.
        </p>
      </div>
      {!network.enabled ? (
        <p className="alert">
          Le module Contacts est éteint : rien de ton carnet n&apos;est lu ni affiché ici. Rallume-le dans Réglages pour voir ton réseau.
        </p>
      ) : (
        <div className="g">
          <Panel id="filtres" title="Filtres" span={12}>
            <form method="get" className="stack">
              <fieldset className="cluster" style={{ border: 0, padding: 0, margin: 0 }}>
                <legend className="tiny soft">Lien géographique</legend>
                {KINDS.map((kind) => (
                  <label key={kind} className="row" style={{ justifyContent: "flex-start", gap: 6 }}>
                    <input type="checkbox" name="lien" value={kind} defaultChecked={kinds.includes(kind)} />
                    <span>{KIND_TITLES[kind]}</span>
                  </label>
                ))}
              </fieldset>
              <div className="cluster">
                <label className="field">
                  <span>Cercle ou projet</span>
                  <select className="select" name="cercle" defaultValue={group ?? ""}>
                    <option value="">Tous</option>
                    {network.groups.map((g) => (
                      <option key={g.key} value={g.key}>
                        {g.label}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="field">
                  <span>Pays</span>
                  <select className="select" name="pays" defaultValue={countryCode ?? ""}>
                    <option value="">Tous</option>
                    {countries.map((c) => (
                      <option key={c.code} value={c.code}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </label>
                <button type="submit" className="btn">
                  Filtrer
                </button>
                {filtered && <Link href="/voyages/reseau">Tout afficher</Link>}
              </div>
            </form>
            <p role="status" style={{ margin: "8px 0 0" }}>
              <b>{view.people}</b> personne{view.people > 1 ? "s" : ""} distincte{view.people > 1 ? "s" : ""} dans{" "}
              <b>{view.countries.length}</b> pays{person ? ` · seulement ${person.name}` : ""}.
              {network.unplacedEncounters > 0 && (
                <span className="tiny soft">
                  {" "}
                  {network.unplacedEncounters} rencontre{network.unplacedEncounters > 1 ? "s" : ""} dont le lieu noté ne correspond à aucun
                  lieu connu de Voyages : non placée{network.unplacedEncounters > 1 ? "s" : ""}.
                </span>
              )}
            </p>
          </Panel>

          {base?.installed && points.length > 0 && (
            <Panel id="carte" title="Sur la carte" aside={<b>{points.length}</b>} span={12}>
              <AtlasMap label="Carte du réseau" points={points} refit />
              {unlocated > 0 && (
                <p className="tiny soft">
                  {unlocated} ville{unlocated > 1 ? "s" : ""} ou pays sans position connue de Voyages : dans la liste, pas sur la carte.
                </p>
              )}
            </Panel>
          )}

          {view.countries.length === 0 && (
            <Panel id="vide" title="Réseau" span={12}>
              <Empty>
                Personne à placer pour l&apos;instant : une adresse dans une fiche, une rencontre avec son lieu, ou un accompagnant noté sur
                un voyage font apparaître quelqu&apos;un ici.
              </Empty>
            </Panel>
          )}
          {view.countries.map((country) => (
            <Panel
              key={country.code ?? "?"}
              id={`pays-${country.code ?? "inconnu"}`}
              title={country.name}
              aside={<b>{country.people}</b>}
              span={6}
            >
              <ul className="list" style={{ gap: 10 }}>
                {country.cities.map((city) => (
                  <li key={city.name ?? "pays"}>
                    <b>{city.name ?? "Dans le pays, ville non précisée"}</b>
                    <ul className="list" style={{ gap: 4, marginTop: 4 }}>
                      {city.people.map((p) => (
                        <li key={p.id}>
                          <Link href={`/contacts/${p.id}`}>{p.name}</Link>
                          <ul className="list" style={{ gap: 0 }}>
                            {p.links.map((l, index) => (
                              <li key={index} className="tiny soft">
                                {LINK_KIND_LABELS[l.kind]}
                                {l.date ? ` · ${l.approximate ? "vers le " : ""}${formatDayYear(l.date)}` : ""} ·{" "}
                                {l.tripId ? <Link href={`/voyages/${l.tripId}`}>{l.detail}</Link> : l.detail}
                              </li>
                            ))}
                          </ul>
                        </li>
                      ))}
                    </ul>
                  </li>
                ))}
              </ul>
            </Panel>
          ))}

          <Panel id="chiffres" title="Chiffres du réseau" span={12}>
            <ul className="list" style={{ gap: 6 }}>
              <li>
                Pays avec au moins un contact : <b>{stats.countriesWithContacts}</b>
              </li>
              <li>
                Rencontres situées, par pays :{" "}
                {stats.encountersByCountry.length
                  ? stats.encountersByCountry.map((e) => `${countryName(e.code)} (${e.count})`).join(", ")
                  : "aucune"}
              </li>
              <li>
                Voyages avec un accompagnant noté : <b>{stats.sharedTrips}</b>
                {stats.sharedCountries.length > 0 &&
                  ` · destinations communes : ${stats.sharedCountries.map((c) => countryName(c)).join(", ")}`}
              </li>
              <li>
                Compagnons les plus fréquents :{" "}
                {stats.companions.length
                  ? stats.companions.slice(0, 8).map((c, index) => (
                      <span key={c.id}>
                        {index > 0 && ", "}
                        <Link href={`/voyages/reseau?personne=${c.id}`}>{c.name}</Link> ({c.trips})
                      </span>
                    ))
                  : "aucun accompagnant noté"}
              </li>
            </ul>
            <p className="tiny soft">
              Un voyage sans accompagnant noté n&apos;est pas forcément un voyage en solo : seul ce que tu as confirmé compte. Rien de cette
              page n&apos;est partagé ni envoyé.
            </p>
          </Panel>
        </div>
      )}
    </div>
  );
}
