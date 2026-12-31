import Link from "@/components/link";
import { Empty, TabLinks } from "@/components/hud";
import { TreksView, type TrekView } from "@/components/sport/treks-view";
import { listPeople } from "@/domains/crm/people";
import { formatDistance, formatInteger } from "@/domains/sport/format";
import { averageDayKm, listTreks, nextLinkable, trekTotals, trekYears } from "@/domains/sport/treks";
import { baseMapStatus } from "@/domains/travel/map-files";
import { mapDirectory } from "@/lib/env";
import { getKeyring, getPool } from "@/server/runtime";
import { requireOwnerPage } from "@/server/session";

export const metadata = { title: "Treks" };

/**
 * Sport › Treks (17 décembre 2026) : les totaux, la carte de toutes les
 * traces (centrée sur la Belgique), puis la liste ; un trek de plusieurs
 * jours montre ses étapes et ses nuits.
 */
export default async function TreksPage({ searchParams }: { searchParams: Promise<{ annee?: string }> }) {
  await requireOwnerPage();
  const pool = getPool();
  const [all, people, base] = await Promise.all([listTreks(pool, getKeyring()), listPeople(pool), baseMapStatus(mapDirectory())]);
  // Refonte du 30/12/2026 : une année à la fois si on veut (`?annee=2026`) ; sans filtre, tous les treks.
  const years = trekYears(all);
  const asked = (await searchParams).annee;
  const year = asked && years.includes(asked) ? asked : null;
  const entries = year ? all.filter((e) => e.firstDay.startsWith(year)) : all;
  const totals = trekTotals(entries);
  const average = averageDayKm(totals);
  const next = nextLinkable(entries);
  const treks: TrekView[] = entries.map((e) => {
    const n = next.get(e.id);
    return {
      ...e,
      days: e.days.map(({ startedAt: _startedAt, ...d }) => d),
      next: n ? { id: n.id, workoutIds: n.days.map((d) => d.workoutId), title: n.title, date: n.firstDay } : null,
    };
  });

  return (
    <div className="stack">
      <div>
        <h1 className="page-title">Treks</h1>
        <p className="page-intro">
          Tes randonnées et tes treks de plusieurs jours, avec leur trace. Survole une trace pour la reconnaître, clique pour sa fiche.
        </p>
      </div>
      {all.length > 0 && (
        <div className="row" style={{ flexWrap: "wrap", alignItems: "center" }}>
          {years.length > 1 ? (
            <TabLinks
              label="Année des treks"
              tabs={[
                { href: "/sport/treks", label: "Toutes", current: year === null },
                ...years.map((y) => ({ href: `/sport/treks?annee=${y}`, label: y, current: y === year })),
              ]}
            />
          ) : (
            <span />
          )}
          <Link className="btn" href="/sport/importer">
            Importer un tracé
          </Link>
        </div>
      )}
      {all.length === 0 ? (
        <section className="panel" aria-label="Aucun trek">
          <Empty>
            Aucune randonnée pour l&apos;instant. Importe ton archive Strava (voir le guide <em>Importer l&apos;archive Strava</em>) ou
            laisse Apple Santé envoyer tes randonnées avec leur route. <Link href="/reglages/sport">Réglages › Sport</Link>
          </Empty>
        </section>
      ) : (
        <>
          <dl className="kpis" aria-label="Totaux des treks">
            <div>
              <dt>Randonnées et treks</dt>
              <dd>{totals.treks}</dd>
            </div>
            <div>
              <dt>Distance</dt>
              <dd>
                {formatDistance(totals.distanceM)}
                {average !== null && totals.days > 1 && (
                  <span className="tiny muted"> · {String(average).replace(".", ",")} km par jour</span>
                )}
              </dd>
            </div>
            <div>
              <dt>Dénivelé positif</dt>
              <dd>{formatInteger(totals.elevationGainM)} m</dd>
            </div>
            <div>
              <dt>Jours de marche</dt>
              <dd>{totals.days}</dd>
            </div>
            <div>
              <dt>Nuits dehors</dt>
              <dd>{totals.nights}</dd>
            </div>
          </dl>
          <TreksView
            key={year ?? "toutes"}
            treks={treks}
            people={people.map((p) => ({ id: p.id, name: p.displayName }))}
            mapInstalled={base.installed}
          />
        </>
      )}
    </div>
  );
}
