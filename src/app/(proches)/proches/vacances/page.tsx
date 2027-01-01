import Link from "@/components/link";
import { Empty, LinkButton } from "@/components/hud";
import { listSharedTrips } from "@/domains/travel/shared-trips";
import { formatDateRange, TRIP_STATUS_LABELS } from "@/domains/travel/format";
import { withMemberScope } from "@/lib/db/member-scope";
import { getPool } from "@/server/runtime";
import { requireMemberSpace } from "@/server/session";

export const metadata = { title: "Vacances" };

/** Espace « Vacances » d'un proche (lot 16) : les voyages qu'Alex partage avec lui. */
export default async function SharedTripsPage() {
  const { session } = await requireMemberSpace("vacances");
  const trips = await withMemberScope(getPool(), session.userId, (db) => listSharedTrips(db, session.userId));
  return (
    <div className="stack">
      <div>
        <LinkButton href="/proches" icon="back">
          Mes espaces
        </LinkButton>
        <h1 className="page-title">Vacances</h1>
        <p className="page-intro">Les voyages qu&apos;Alex partage avec toi.</p>
      </div>
      <section className="panel" aria-labelledby="voyages">
        <h2 id="voyages" className="lbl">
          <span>Voyages</span>
          <b>{trips.length}</b>
        </h2>
        {trips.length === 0 ? (
          <Empty>Aucun voyage partagé pour l&apos;instant.</Empty>
        ) : (
          <ul className="list" aria-label="Voyages partagés">
            {trips.map((t) => (
              <li key={t.id} className="row">
                <span>
                  <Link href={`/proches/vacances/${t.id}`}>
                    <strong>{t.title}</strong>
                  </Link>
                  {t.destination && <span className="tiny soft"> · {t.destination}</span>}
                </span>
                <span className="tiny mono muted">
                  {t.startsOn && t.endsOn ? formatDateRange(t.startsOn, t.endsOn) : ""} · {TRIP_STATUS_LABELS[t.status]}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
