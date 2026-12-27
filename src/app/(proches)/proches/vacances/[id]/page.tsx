import Link from "@/components/link";
import { notFound } from "next/navigation";
import { formatDay } from "@/components/format";
import { Empty, Panel } from "@/components/hud";
import { AddTripItem, ToggleTripItem } from "@/components/spaces/trip-checklist";
import { getSharedTrip } from "@/domains/travel/shared-trips";
import { countryName } from "@/domains/travel/countries";
import { formatDateRange, TRIP_STATUS_LABELS } from "@/domains/travel/format";
import { allowsSpace } from "@/lib/spaces";
import { withMemberScope } from "@/lib/db/member-scope";
import { getPool } from "@/server/runtime";
import { requireMemberSpace } from "@/server/session";

export const metadata = { title: "Voyage" };

/**
 * Un voyage partagé (espace « Vacances », lot 16) : itinéraire, checklist et
 * photos. En écriture, le proche ajoute une chose à préparer et coche la
 * checklist. Un voyage qui ne lui est pas partagé n'existe pas pour lui.
 */
export default async function SharedTripPage({ params }: { params: Promise<{ id: string }> }) {
  const { session, grants } = await requireMemberSpace("vacances");
  const id = (await params).id;
  const trip = await withMemberScope(getPool(), session.userId, (db) => getSharedTrip(db, session.userId, id));
  if (!trip) notFound();
  const canEdit = allowsSpace(grants, "vacances", "write");
  const open = trip.checklist.filter((t) => !t.done).length;

  return (
    <div className="stack">
      <div>
        <p className="tiny">
          <Link href="/proches/vacances">← Vacances</Link>
        </p>
        <h1 className="page-title">{trip.title}</h1>
        <p className="page-intro">
          {[
            trip.destination,
            trip.startsOn && trip.endsOn ? formatDateRange(trip.startsOn, trip.endsOn) : null,
            TRIP_STATUS_LABELS[trip.status],
          ]
            .filter(Boolean)
            .join(" · ")}
        </p>
      </div>
      <div className="g">
        <Panel id="itineraire" title="Itinéraire" aside={<b>{trip.itinerary.length}</b>} span={6}>
          {trip.itinerary.length === 0 ? (
            <Empty>Pas encore d&apos;étape.</Empty>
          ) : (
            <ol className="list" style={{ gap: 10 }}>
              {trip.itinerary.map((s) => (
                <li key={s.id} className="stack" style={{ gap: 2 }}>
                  <span>
                    <strong>{s.name}</strong>
                    <span className="tiny soft">
                      {" "}
                      · {[s.city, s.countryCode ? countryName(s.countryCode) : null].filter(Boolean).join(", ")}
                    </span>
                  </span>
                  {(s.arriveOn || s.leaveOn) && (
                    <span className="tiny mono muted">
                      {[s.arriveOn ? `arrivée ${formatDay(s.arriveOn)}` : null, s.leaveOn ? `départ ${formatDay(s.leaveOn)}` : null]
                        .filter(Boolean)
                        .join(" · ")}
                    </span>
                  )}
                  {s.notes && <span className="tiny soft">{s.notes}</span>}
                </li>
              ))}
            </ol>
          )}
        </Panel>
        <Panel id="checklist" title="À préparer" aside={<b>{open}</b>} span={6}>
          {trip.checklist.length === 0 ? (
            <Empty>Rien à préparer pour l&apos;instant.</Empty>
          ) : (
            <ul className="list" aria-label="À préparer" style={{ gap: 8 }}>
              {trip.checklist.map((t) => (
                <li key={t.id} className="row">
                  {canEdit ? (
                    <ToggleTripItem key={`${t.id}-${t.done}`} tripId={trip.id} taskId={t.id} title={t.title} done={t.done} />
                  ) : (
                    <span>
                      {t.done ? "✓ " : ""}
                      {t.title}
                    </span>
                  )}
                  {t.dueOn && <span className="tiny mono muted">{formatDay(t.dueOn)}</span>}
                </li>
              ))}
            </ul>
          )}
          {canEdit && <AddTripItem tripId={trip.id} />}
        </Panel>
        <Panel id="photos" title="Photos" aside={<b>{trip.photoCount}</b>} span={12}>
          {trip.photos.length === 0 ? (
            <Empty>Pas encore de photo.</Empty>
          ) : (
            <ul className="cluster" aria-label="Photos" style={{ listStyle: "none", padding: 0, gap: 8 }}>
              {trip.photos.map((p) => (
                <li key={p.assetId}>
                  <a href={`/api/espaces/vacances/${trip.id}/photos/${p.assetId}?taille=apercu`} target="_blank" rel="noreferrer noopener">
                    {/* eslint-disable-next-line @next/next/no-img-element -- vignette servie par SYLAS depuis Immich */}
                    <img
                      src={`/api/espaces/vacances/${trip.id}/photos/${p.assetId}`}
                      alt={`${p.video ? "Vidéo" : "Photo"} du ${formatDay(p.localDay)}`}
                      width={120}
                      height={120}
                      loading="lazy"
                      style={{ objectFit: "cover", borderRadius: 8 }}
                    />
                  </a>
                </li>
              ))}
            </ul>
          )}
          {trip.photoCount > trip.photos.length && (
            <p className="tiny soft">
              {trip.photos.length} photos sur {trip.photoCount}, les favorites d&apos;abord.
            </p>
          )}
        </Panel>
      </div>
    </div>
  );
}
