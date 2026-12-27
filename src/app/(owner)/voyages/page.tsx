import Link from "@/components/link";
import { Suspense } from "react";
import { Empty, Panel } from "@/components/hud";
import { TripForm } from "@/components/memory/trip-forms";
import { FicheButton, FicheHost } from "@/components/today/fiche-dialog";
import { localDate } from "@/lib/time";
import { countryName } from "@/domains/travel/countries";
import { countdown, formatDateRange, nightsBetween, TRIP_STATUS_LABELS } from "@/domains/travel/format";
import { mapData } from "@/domains/travel/map";
import { listTrips, type Trip } from "@/domains/travel/trips";
import { immichStatus } from "@/connectors/photos-accounts";
import { getHomeStation, listTrainRoutes, trainBoards } from "@/domains/travel/trains";
import { AwaitAddTrainRoute, AwaitHomeStation, AwaitTrainBoards } from "@/components/travel/train-board";
import { getPool, getTrainSource } from "@/server/runtime";
import { requireOwnerPage } from "@/server/session";

export const metadata = { title: "Voyages" };

function TripLine({ trip, today }: { trip: Trip; today: string }) {
  const dates = trip.startsOn && trip.endsOn ? formatDateRange(trip.startsOn, trip.endsOn) : "pas encore de dates";
  const details = [
    trip.startsOn && trip.endsOn
      ? `${nightsBetween(trip.startsOn, trip.endsOn)} nuit${nightsBetween(trip.startsOn, trip.endsOn) > 1 ? "s" : ""}`
      : "",
    trip.countries.map(countryName).join(", "),
    trip.photos ? `${trip.photos} photo${trip.photos > 1 ? "s" : ""}` : "",
    trip.journalSource === "alex" ? "carnet écrit" : trip.journalSource === "claude" ? "brouillon de carnet" : "",
  ].filter(Boolean);
  return (
    <li className="stack" style={{ gap: 2 }}>
      <div className="row">
        <Link href={`/voyages/${trip.id}`}>{trip.title}</Link>
        {/* Plan unique 19 : la fenêtre du départ, dans Vacances seulement (Aujourd'hui n'en montre que le créneau). */}
        {(trip.status === "upcoming" || trip.status === "ongoing") && trip.startsOn && (
          <FicheButton fiche={`voyage:${trip.id}`} className="btn small" label={`Fiche du départ : ${trip.title}`}>
            Départ
          </FicheButton>
        )}
        <span className="mono tiny" data-tone={trip.status === "ongoing" ? "warning" : undefined}>
          {trip.status === "upcoming" && trip.startsOn ? countdown(today, trip.startsOn) : TRIP_STATUS_LABELS[trip.status]}
        </span>
      </div>
      <p className="tiny soft" style={{ margin: 0 }}>
        {trip.destination ? `${trip.destination} · ` : ""}
        {dates}
        {details.length ? ` · ${details.join(" · ")}` : ""}
      </p>
    </li>
  );
}

/**
 * Voyages (lot 6, ADR 0030) : en cours, à venir, idées et voyages passés ;
 * la carte, les lieux, et le formulaire d'un nouveau voyage.
 */
export default async function TravelPage() {
  await requireOwnerPage();
  const pool = getPool();
  const today = localDate();
  const [trips, map, immich] = await Promise.all([listTrips(pool, today), mapData(pool, today), immichStatus(pool)]);
  const ongoing = trips.filter((t) => t.status === "ongoing");
  const upcoming = trips.filter((t) => t.status === "upcoming");
  const ideas = trips.filter((t) => t.status === "idea");
  const past = trips.filter((t) => t.status === "past");
  const visited = map.pins.filter((p) => p.status === "visited" || p.status === "confirmed").length;
  const toConfirm = map.pins.filter((p) => p.status === "to_confirm").length;
  const planned = map.pins.filter((p) => p.status === "planned").length;
  // Lot 20 : trajets en train habituels. Les horaires et la liste des gares viennent d'iRail, sans bloquer la page.
  const trains = getTrainSource();
  const trainRoutes = await listTrainRoutes(pool);
  const boards = trains && trainRoutes.length ? trainBoards(pool, trains) : null;
  const stations = trains ? trains.stations().catch(() => null) : null;
  const homeStation = await getHomeStation(pool);

  return (
    <div className="stack">
      <div>
        <h1 className="page-title">Voyages</h1>
        <p className="page-intro">
          Prépare, vis et garde chaque voyage : itinéraire, billets, budget, checklist, puis les photos d&apos;Immich, les pins de la carte
          et le carnet que Claude t&apos;écrit à la fin.
        </p>
      </div>
      {!immich.connected && (
        <p className="alert" data-tone="warning">
          Immich n&apos;est pas branché : les photos et les pins des voyages viendront quand il le sera (
          <Link href="/reglages/photos">Réglages › Photos</Link>).
        </p>
      )}
      <div className="g">
        {ongoing.length > 0 && (
          <Panel id="en-cours" title="En cours" span={12}>
            <ul className="list" style={{ gap: 10 }}>
              {ongoing.map((t) => (
                <TripLine key={t.id} trip={t} today={today} />
              ))}
            </ul>
          </Panel>
        )}
        <Panel id="a-venir" title="À venir" aside={<b>{upcoming.length}</b>} span={6}>
          {upcoming.length === 0 ? (
            <Empty>Aucun voyage prévu. Une réservation reçue par mail en créera un, ou ajoute-le ci-dessous.</Empty>
          ) : (
            <ul className="list" style={{ gap: 10 }}>
              {upcoming.map((t) => (
                <TripLine key={t.id} trip={t} today={today} />
              ))}
            </ul>
          )}
        </Panel>
        <Panel id="idees" title="Idées" aside={<b>{ideas.length}</b>} span={6}>
          {ideas.length === 0 ? (
            <Empty>Pas d&apos;idée de voyage en attente. Un voyage sans dates reste une idée.</Empty>
          ) : (
            <ul className="list" style={{ gap: 10 }}>
              {ideas.map((t) => (
                <TripLine key={t.id} trip={t} today={today} />
              ))}
            </ul>
          )}
        </Panel>
        <Panel id="passes" title="Voyages passés" aside={<b>{past.length}</b>} span={8}>
          {past.length === 0 ? (
            <Empty>Aucun voyage passé pour l&apos;instant.</Empty>
          ) : (
            <ul className="list" style={{ gap: 10 }}>
              {past.map((t) => (
                <TripLine key={t.id} trip={t} today={today} />
              ))}
            </ul>
          )}
        </Panel>
        <Panel id="carte" title="Carte" aside={<Link href="/voyages/carte">Ouvrir</Link>} span={4}>
          <p className="big">
            {map.atlasCountries.length}
            <small> pays visité{map.atlasCountries.length > 1 ? "s" : ""}</small>
          </p>
          <p className="tiny soft">
            {visited} lieu{visited > 1 ? "x" : ""} sur la carte
            {planned ? `, ${planned} prévu${planned > 1 ? "s" : ""}` : ""}
            {toConfirm ? `, ${toConfirm} à confirmer` : ""}. <Link href="/voyages/imports">Importer</Link>
          </p>
        </Panel>
        <Panel id="trains" title="Trains (SNCB)" aside={<b>{trainRoutes.length}</b>} span={12}>
          {!trains ? (
            <Empty>iRail est coupé sur ce serveur (SYLAS_IRAIL_URL=off) : les horaires des trains ne sont pas lus.</Empty>
          ) : (
            <div className="stack">
              {boards ? (
                <Suspense fallback={<p className="tiny soft">Lecture des horaires chez iRail…</p>}>
                  <AwaitTrainBoards boards={boards} removable />
                </Suspense>
              ) : (
                <Empty>
                  Aucun trajet habituel. Ajoute ceux que tu prends souvent : leurs prochains trains s&apos;afficheront ici et dans
                  Aujourd&apos;hui.
                </Empty>
              )}
              {stations && (
                <Suspense fallback={<p className="tiny soft">Lecture des gares…</p>}>
                  <AwaitAddTrainRoute stations={stations} />
                  <AwaitHomeStation stations={stations} current={homeStation} />
                </Suspense>
              )}
            </div>
          )}
        </Panel>
        <Panel id="nouveau" title="Nouveau voyage" span={12}>
          <TripForm today={today} />
        </Panel>
      </div>
      <FicheHost kinds={["voyage"]} />
    </div>
  );
}
