import { formatTime } from "../format";
import { Empty } from "../hud";
import { formatDateTime } from "../format";
import type { AppointmentTrains, Station, TrainBoard, TrainTrip } from "@/domains/travel/trains";
import { AddTrainRoute, HomeStationForm, RemoveTrainRoute } from "./train-forms";

/**
 * Prochains trains des trajets habituels (lot 20), lus chez iRail : heure,
 * retard, voie, durée, correspondances, et les perturbations qui nomment une
 * des deux gares. Rendu sur le serveur ; seul « Retirer » est un bouton.
 */
function delay(minutes: number) {
  return minutes > 0 ? <span data-tone="warning"> +{minutes}</span> : null;
}

function TripLine({ trip }: { trip: TrainTrip }) {
  const transfers = trip.transfers === 0 ? "direct" : `${trip.transfers} correspondance${trip.transfers > 1 ? "s" : ""}`;
  return (
    <li className="train-trip" data-canceled={trip.canceled || undefined}>
      <span className="mono">
        {formatTime(trip.departure)}
        {delay(trip.departureDelay)} → {formatTime(trip.arrival)}
        {delay(trip.arrivalDelay)}
      </span>
      <span className="tiny soft">
        {trip.canceled ? (
          <strong data-tone="critical">Supprimé</strong>
        ) : (
          [trip.departurePlatform ? `voie ${trip.departurePlatform}` : null, `${trip.durationMinutes} min`, transfers, trip.train]
            .filter(Boolean)
            .join(" · ")
        )}
      </span>
    </li>
  );
}

export function TrainBoards({ boards, removable = false }: { boards: TrainBoard[]; removable?: boolean }) {
  return (
    <ul className="list" style={{ gap: 14 }}>
      {boards.map(({ route, trips, disturbances, unavailable }) => {
        const name = `${route.fromName} → ${route.toName}`;
        return (
          <li key={route.id} className="stack" style={{ gap: 6 }}>
            <div className="row">
              <strong>{route.label ? `${route.label} · ${name}` : name}</strong>
              {removable && <RemoveTrainRoute id={route.id} name={name} />}
            </div>
            {unavailable ? (
              <p className="tiny warn">iRail ne répond pas pour ce trajet : réessaie dans quelques minutes.</p>
            ) : trips.length === 0 ? (
              <Empty>Plus de train annoncé sur ce trajet pour le moment.</Empty>
            ) : (
              <ul className="list" aria-label={`Prochains trains ${name}`} style={{ gap: 4 }}>
                {trips.map((t, i) => (
                  <TripLine key={`${t.departure}-${i}`} trip={t} />
                ))}
              </ul>
            )}
            {disturbances.map((d, i) => (
              <p key={i} className="alert tiny" data-tone="warning">
                {d.link ? (
                  <a href={d.link} target="_blank" rel="noreferrer noopener">
                    {d.title}
                  </a>
                ) : (
                  d.title
                )}
              </p>
            ))}
          </li>
        );
      })}
    </ul>
  );
}

/**
 * Les horaires arrivent d'iRail pendant que la page s'affiche déjà (Suspense) :
 * un iRail lent ne retarde jamais le reste de l'écran.
 */
export async function AwaitTrainBoards({ boards, removable }: { boards: Promise<TrainBoard[]>; removable?: boolean }) {
  return <TrainBoards boards={await boards} removable={removable} />;
}

export async function AwaitAddTrainRoute({ stations }: { stations: Promise<Station[] | null> }) {
  const list = await stations;
  if (!list?.length) {
    return <p className="tiny warn">La liste des gares d&apos;iRail n&apos;a pas pu être lue : réessaie dans quelques minutes.</p>;
  }
  return <AddTrainRoute stations={list} />;
}

export async function AwaitHomeStation({ stations, current }: { stations: Promise<Station[] | null>; current: Station | null }) {
  const list = await stations;
  if (!list?.length) return null;
  return <HomeStationForm stations={list} current={current} />;
}

/** Trains vers les prochains rendez-vous (lot 20) : les deux derniers qui arrivent à temps, marge comprise. */
export async function AwaitAppointmentTrains({
  appointments,
  emptyText,
}: {
  appointments: Promise<AppointmentTrains[]>;
  emptyText?: string;
}) {
  const list = await appointments;
  if (!list.length) return emptyText ? <p className="tiny soft">{emptyText}</p> : null;
  return (
    <ul className="list" aria-label="Trains vers tes rendez-vous" style={{ gap: 14 }}>
      {list.map((a) => {
        const name = `${a.title} · ${a.station.name}, ${formatDateTime(a.start)}`;
        return (
          <li key={`${a.eventId}-${a.start.toISOString()}`} className="stack" style={{ gap: 6 }}>
            <strong>Pour {name}</strong>
            {a.unavailable ? (
              <p className="tiny warn">iRail ne répond pas pour ce trajet : réessaie dans quelques minutes.</p>
            ) : a.trips.length === 0 ? (
              <p className="tiny soft">Aucun train n&apos;arrive à temps : regarde un départ plus tôt, ou un autre moyen.</p>
            ) : (
              <ul className="list" aria-label={`Trains pour ${a.title}`} style={{ gap: 4 }}>
                {a.trips.map((t, i) => (
                  <TripLine key={`${t.departure}-${i}`} trip={t} />
                ))}
              </ul>
            )}
          </li>
        );
      })}
    </ul>
  );
}
