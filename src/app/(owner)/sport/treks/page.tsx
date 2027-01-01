import Link from "@/components/link";
import { formatDayLong } from "@/components/format";
import { Empty, TabLinks } from "@/components/hud";
import { nextTrek, TRAINING_WINDOW_DAYS } from "@/domains/sport/next-trek";
import { localDate } from "@/lib/time";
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
  const [all, people, base, upcoming] = await Promise.all([
    listTreks(pool, getKeyring()),
    listPeople(pool),
    baseMapStatus(mapDirectory()),
    nextTrek(pool, localDate()),
  ]);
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
      {/* 31/12/2026 : un trek à venir est un voyage marqué « trek » ; Sport montre sa préparation, Voyages la tient. */}
      <section className="panel" aria-labelledby="t-prochain">
        <h2 id="t-prochain" className="lbl">
          <span>Prochain trek</span>
          {upcoming?.daysLeft != null && upcoming.daysLeft > 0 && (
            <span>
              dans {upcoming.daysLeft} jour{upcoming.daysLeft > 1 ? "s" : ""}
            </span>
          )}
        </h2>
        {!upcoming ? (
          <p className="tiny soft" style={{ margin: 0 }}>
            Aucun trek à venir. Pour en préparer un, crée un voyage et coche « C&apos;est un trek » : sa checklist reçoit une liste de sac,
            et sa préparation s&apos;affiche ici. <Link href="/voyages#nouveau">Préparer un trek dans Voyages</Link>
          </p>
        ) : (
          <div className="stack" style={{ gap: 8 }}>
            <p style={{ margin: 0 }}>
              <b>{upcoming.title}</b>
              <span className="tiny muted">
                {upcoming.destination ? ` · ${upcoming.destination}` : ""}
                {upcoming.startsOn && upcoming.endsOn
                  ? ` · du ${formatDayLong(upcoming.startsOn)} au ${formatDayLong(upcoming.endsOn)} · ${upcoming.days} jour${(upcoming.days ?? 0) > 1 ? "s" : ""}`
                  : " · pas encore de dates"}
                {upcoming.daysLeft !== null && upcoming.daysLeft <= 0 ? " · en cours" : ""}
              </span>
            </p>
            <dl className="sport-overview">
              <div className="sport-overview-tile">
                <dt className="tiny muted">Préparation</dt>
                <dd>
                  <b>{upcoming.preparation ? `${upcoming.preparation.done} sur ${upcoming.preparation.total}` : "pas de checklist"}</b>
                  {upcoming.preparation && <span className="tiny muted"> · lignes de la checklist faites</span>}
                </dd>
              </div>
              <div className="sport-overview-tile">
                <dt className="tiny muted">Sac</dt>
                <dd>
                  <b>{upcoming.pack ? `${upcoming.pack.done} sur ${upcoming.pack.total}` : "pas de liste de sac"}</b>
                  {upcoming.pack && upcoming.pack.open.length > 0 && (
                    <span className="tiny muted"> · reste : {upcoming.pack.open.slice(0, 3).join(" ; ")}</span>
                  )}
                </dd>
              </div>
              <div className="sport-overview-tile">
                <dt className="tiny muted">Entraînement</dt>
                <dd>
                  <b>
                    {upcoming.training.longOutings} sortie{upcoming.training.longOutings > 1 ? "s" : ""} longue
                    {upcoming.training.longOutings > 1 ? "s" : ""}
                  </b>
                  <span className="tiny muted">
                    {" "}
                    · en {TRAINING_WINDOW_DAYS / 7} semaines
                    {upcoming.training.longestHikeKm
                      ? ` · plus longue randonnée : ${String(upcoming.training.longestHikeKm).replace(".", ",")} km`
                      : ""}
                  </span>
                </dd>
              </div>
            </dl>
            <p className="tiny soft" style={{ margin: 0 }}>
              Sortie longue : une randonnée d&apos;au moins 10 km ou une course d&apos;au moins 12 km.{" "}
              <Link href={`/voyages/${upcoming.tripId}#checklist`}>Voir la préparation dans Voyages</Link>
            </p>
          </div>
        )}
      </section>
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
              <dd>
                {formatInteger(totals.elevationGainM)} m
                {totals.maxEleM !== null && <span className="tiny muted"> · le plus haut : {formatInteger(totals.maxEleM)} m</span>}
              </dd>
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
