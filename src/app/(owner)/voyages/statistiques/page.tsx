import Link from "@/components/link";
import { formatDayYear } from "@/components/format";
import { Panel } from "@/components/hud";
import { localDate } from "@/lib/time";
import { loadAtlasFacts } from "@/domains/travel/atlas";
import { countryName } from "@/domains/travel/countries";
import { loadStatsExtras } from "@/domains/travel/stats-store";
import { computeAtlasStats, periodOfYears, type Figure, type FigureItem } from "@/domains/travel/stats";
import { getPool } from "@/server/runtime";
import { requireOwnerPage } from "@/server/session";

export const metadata = { title: "Statistiques" };

const NATURE_LABELS = { exact: "exact", estimate: "estimation", unavailable: "indisponible" } as const;
const SHOWN = 300;

const hrefOf = (item: FigureItem) =>
  item.kind === "trip"
    ? `/voyages/${item.id}`
    : item.kind === "place"
      ? `/voyages/lieux/${item.id}`
      : /^[A-Z]{2}$/.test(item.id)
        ? `/voyages/lieux#pays-${item.id}`
        : null;

/** Un chiffre et, dépliés, sa méthode et les éléments qui le composent. */
function FigureRow({ figure }: { figure: Figure }) {
  return (
    <li>
      <details id={`chiffre-${figure.id}`}>
        <summary>
          {figure.label} : <b>{figure.text}</b>
          {figure.nature !== "exact" && <span className="tiny soft"> · {NATURE_LABELS[figure.nature]}</span>}
        </summary>
        <p className="tiny soft" style={{ margin: "4px 0" }}>
          {figure.method}
        </p>
        {figure.items.length > 0 && (
          <ul className="list" style={{ gap: 2, columns: "16rem" }}>
            {figure.items.slice(0, SHOWN).map((item, index) => {
              const href = hrefOf(item);
              return (
                <li key={`${item.kind}-${item.id}-${index}`}>
                  {href ? <Link href={href}>{item.label}</Link> : item.label}
                  {item.detail && <span className="tiny soft"> · {item.detail}</span>}
                </li>
              );
            })}
          </ul>
        )}
        {figure.items.length > SHOWN && (
          <p className="tiny soft">
            {SHOWN} éléments affichés sur {figure.items.length}.
          </p>
        )}
      </details>
    </li>
  );
}

/**
 * Statistiques des voyages (atlas, 24/12/2026) : chaque chiffre s'ouvre sur ce
 * qui le compose, avec sa méthode. La page dit la période, la couverture des
 * données et ce qui reste inconnu ; elle marche avec les seuls exports CSV.
 */
export default async function TravelStatsPage({ searchParams }: { searchParams: Promise<{ de?: string; a?: string }> }) {
  await requireOwnerPage();
  const today = localDate();
  const [facts, extras] = await Promise.all([loadAtlasFacts(getPool()), loadStatsExtras(getPool(), today)]);
  const all = computeAtlasStats(facts, { today, extras });
  const { de, a } = await searchParams;
  const year = (value: string | undefined) => (value && /^\d{4}$/.test(value) ? Number(value) : null);
  const from = year(de);
  const to = year(a) ?? from;
  const period = from !== null && to !== null ? periodOfYears(from, to) : null;
  const stats = period ? computeAtlasStats(facts, { today, period, extras }) : all;
  const years = all.years.map((y) => y.year);
  const c = all.coverage;

  return (
    <div className="stack">
      <div>
        <h1 className="page-title">Statistiques</h1>
        <p className="page-intro">
          Chaque chiffre s&apos;ouvre : sa méthode, puis les lieux, pays ou voyages qui le composent. Un chiffre indisponible n&apos;est pas
          un zéro.
        </p>
      </div>
      <div className="g">
        <Panel id="periode" title="Période et couverture" span={12}>
          <p style={{ margin: 0 }}>
            <b>{period ? (from === to ? `Année ${from}` : `De ${Math.min(from!, to!)} à ${Math.max(from!, to!)}`) : "Depuis toujours"}</b>
            {period && (
              <>
                {" "}
                · <Link href="/voyages/statistiques">Depuis toujours</Link>
              </>
            )}
          </p>
          {years.length > 0 && (
            <form method="get" className="cluster" style={{ margin: "8px 0" }}>
              <label className="field">
                <span>De l&apos;année</span>
                <select className="select" name="de" defaultValue={String(from ?? years[0])}>
                  {years.map((y) => (
                    <option key={y} value={y}>
                      {y}
                    </option>
                  ))}
                </select>
              </label>
              <label className="field">
                <span>À l&apos;année</span>
                <select className="select" name="a" defaultValue={String(to ?? years[years.length - 1])}>
                  {years.map((y) => (
                    <option key={y} value={y}>
                      {y}
                    </option>
                  ))}
                </select>
              </label>
              <button type="submit" className="btn">
                Afficher
              </button>
            </form>
          )}
          <p className="tiny soft" style={{ margin: 0 }}>
            {c.from && c.to ? `Documenté du ${formatDayYear(c.from)} au ${formatDayYear(c.to)}` : "Aucune visite datée pour l'instant"} :{" "}
            {c.datedTrips} voyage{c.datedTrips > 1 ? "s" : ""} daté{c.datedTrips > 1 ? "s" : ""}, {c.datedPlaces} lieu
            {c.datedPlaces > 1 ? "x" : ""} avec une date. Hors chronologie : {c.confirmedUndated} lieu{c.confirmedUndated > 1 ? "x" : ""}{" "}
            confirmé{c.confirmedUndated > 1 ? "s" : ""} sans date (compté{c.confirmedUndated > 1 ? "s" : ""} depuis toujours, dans aucune
            année), {c.toConfirm} à confirmer (compté{c.toConfirm > 1 ? "s" : ""} nulle part), {c.undatedTrips} voyage
            {c.undatedTrips > 1 ? "s" : ""} sans dates. Historique partiel : seul ce qui est saisi ou importé apparaît.
          </p>
        </Panel>
        {stats.sections.map((section) => (
          <Panel key={section.id} id={section.id} title={section.title} span={section.id === "en-plus" ? 12 : 6}>
            <ul className="list" style={{ gap: 6 }}>
              {section.figures.map((figure) => (
                <FigureRow key={figure.id} figure={figure} />
              ))}
            </ul>
          </Panel>
        ))}
        {stats.years.length > 0 && (
          <Panel id="annees" title="Année par année" span={12}>
            <div className="table-wrap">
              <table className="table">
                <caption className="sr">
                  Voyages, nuits, kilomètres à vol d&apos;oiseau, lieux et nouveaux pays par année (visites datées)
                </caption>
                <thead>
                  <tr>
                    <th scope="col">Année</th>
                    <th scope="col">Voyages</th>
                    <th scope="col">Nuits</th>
                    <th scope="col">Km à vol d&apos;oiseau</th>
                    <th scope="col">Lieux</th>
                    <th scope="col">Nouveaux pays</th>
                  </tr>
                </thead>
                <tbody>
                  {stats.years.map((y) => (
                    <tr key={y.year}>
                      <th scope="row">
                        <Link href={`/voyages/statistiques?de=${y.year}&a=${y.year}`}>{y.year}</Link>
                      </th>
                      <td className="mono">{y.trips}</td>
                      <td className="mono">{y.nights}</td>
                      <td className="mono">{y.km}</td>
                      <td className="mono">{y.places}</td>
                      <td>{y.newCountries.length ? y.newCountries.map((code) => countryName(code)).join(", ") : "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="tiny soft">
              Seules les visites datées entrent dans ce tableau. <Link href="/voyages/chronologie">Rejouer la chronologie</Link>
            </p>
          </Panel>
        )}
      </div>
    </div>
  );
}
