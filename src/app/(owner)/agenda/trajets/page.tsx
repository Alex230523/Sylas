import Link from "@/components/link";
import { Suspense } from "react";
import { AddMenu, DialogButton } from "@/components/add-menu";
import { CommuteModeSelect, PlaceForm, RemoveCommute, RemovePlace } from "@/components/calendar/place-forms";
import { ConnectRoutesForm, DisconnectRoutes, EstimateRouteForm } from "@/components/calendar/route-forms";
import { formatDay, formatDayTime } from "@/components/format";
import { Empty, Panel } from "@/components/hud";
import { AwaitAddTrainRoute, AwaitHomeStation, AwaitTrainBoards } from "@/components/travel/train-board";
import {
  COMMUTE_MODE_LABELS,
  commuteHabits,
  formatCommute,
  HABIT_MIN_COMMUTES,
  habitSentence,
  PLACE_KIND_LABELS,
} from "@/domains/calendar/commute-format";
import { listCommutes, listPlaces } from "@/domains/calendar/places";
import { DEFAULT_MONTHLY_QUOTA, formatDistance, listEstimates, MAX_MONTHLY_QUOTA, routesStatus } from "@/domains/calendar/routes";
import { getHomeStation, listTrainRoutes, trainBoards } from "@/domains/travel/trains";
import { publicUrl } from "@/lib/env";
import { localDate } from "@/lib/time";
import { getPool, getRouteSourceFactory, getTrainSource } from "@/server/runtime";
import { requireOwnerPage } from "@/server/session";

export const metadata = { title: "Trajets et lieux" };

/** Combien de trajets récents la page montre ; l'habitude, elle, se calcule sur tous. */
const RECENT = 12;

/**
 * Agenda › Trajets et lieux (demande d'Alex du 1er janvier 2027, ADR 0085). Ses lieux fréquents, les trajets que
 * son iPhone mesure seul entre eux (« je pars », « j'arrive »), la durée que SYLAS en apprend, et ses trains
 * habituels, qui étaient dans Voyages. Rien ne sort de SYLAS ici, sauf la lecture des horaires chez iRail et, si
 * Alex a branché sa clé, les deux adresses d'un trajet qu'il demande à Google d'estimer (ADR 0086).
 */
export default async function CommutesPage() {
  await requireOwnerPage();
  const pool = getPool();
  const today = localDate();
  const [places, commutes, trainRoutes, homeStation, routes, estimates] = await Promise.all([
    listPlaces(pool),
    listCommutes(pool),
    listTrainRoutes(pool),
    getHomeStation(pool),
    routesStatus(pool, today),
    listEstimates(pool),
  ]);
  const routesAllowed = getRouteSourceFactory() !== null;
  const withAddress = places.filter((p) => p.address);
  const names = new Map(places.map((p) => [p.id, p.name]));
  const pair = (from: string, to: string) => `${names.get(from) ?? "?"} vers ${names.get(to) ?? "?"}`;
  const habits = commuteHabits(commutes);
  // Les horaires et la liste des gares viennent d'iRail, sans bloquer la page.
  const trains = getTrainSource();
  const boards = trains && trainRoutes.length ? trainBoards(pool, trains) : null;
  const stations = trains ? trains.stations().catch(() => null) : null;
  const endpoint = new URL("/api/capture/trajets", publicUrl()).href;

  return (
    <div className="stack">
      <div className="row" style={{ alignItems: "flex-end", flexWrap: "wrap" }}>
        <div>
          <h1 className="page-title">Trajets et lieux</h1>
          <p className="page-intro" style={{ marginBottom: 0 }}>
            Tes lieux fréquents, et le temps que tu mets vraiment pour aller de l&apos;un à l&apos;autre.
          </p>
        </div>
        <div className="cluster">
          <AddMenu entries={[{ id: "nouveau-lieu", label: "Ajouter un lieu", title: "Nouveau lieu", content: <PlaceForm /> }]} />
        </div>
      </div>
      <div className="g">
        <Panel id="lieux" title="Lieux" aside={<b>{places.length}</b>} span={6}>
          {places.length === 0 ? (
            <Empty>Aucun lieu. Commence par ton domicile et les deux ou trois endroits où tu vas le plus souvent.</Empty>
          ) : (
            <ul className="list">
              {places.map((place) => (
                <li key={place.id} className="row" style={{ flexWrap: "wrap" }}>
                  <span>
                    <b>{place.name}</b> <span className="tiny soft">{PLACE_KIND_LABELS[place.kind]}</span>
                    {place.address && <span className="tiny soft"> · {place.address}</span>}
                  </span>
                  <DialogButton label="Modifier" hidden={` : ${place.name}`} title={place.name} keepOpen>
                    <div className="stack">
                      <PlaceForm place={place} />
                      <RemovePlace id={place.id} name={place.name} />
                    </div>
                  </DialogButton>
                </li>
              ))}
            </ul>
          )}
        </Panel>
        <Panel id="habitudes" title="Durées apprises" aside={<b>{habits.length}</b>} span={6}>
          {habits.length === 0 ? (
            <Empty>
              Rien encore. Dès que ton iPhone signale un départ d&apos;un lieu puis une arrivée dans un autre, le trajet s&apos;affiche ici.
            </Empty>
          ) : (
            <ul className="list">
              {habits.map((habit) => (
                <li key={`${habit.fromPlaceId}-${habit.toPlaceId}-${habit.mode ?? ""}`}>
                  <b>{pair(habit.fromPlaceId, habit.toPlaceId)}</b>{" "}
                  <span className="tiny soft">{habit.mode ? COMMUTE_MODE_LABELS[habit.mode] : "moyen non précisé"}</span>
                  <br />
                  <span>{habitSentence(habit)}</span>{" "}
                  <span className="tiny soft">
                    · {habit.count} trajet{habit.count > 1 ? "s" : ""}
                    {habit.usualSeconds === null ? ` (l'habitude se lit à partir de ${HABIT_MIN_COMMUTES})` : ""}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Panel>
        <Panel id="recents" title="Derniers trajets" span={12}>
          {commutes.length === 0 ? (
            <Empty>Aucun trajet mesuré.</Empty>
          ) : (
            <ul className="list">
              {commutes.slice(0, RECENT).map((commute) => {
                const label = `${pair(commute.fromPlaceId, commute.toPlaceId)}, ${formatDayTime(commute.leftAt)}`;
                return (
                  <li key={commute.id} className="row" style={{ flexWrap: "wrap" }}>
                    <span>
                      <b>{pair(commute.fromPlaceId, commute.toPlaceId)}</b> · {formatCommute(commute.seconds)}{" "}
                      <span className="tiny soft">{formatDayTime(commute.leftAt)}</span>
                    </span>
                    <span className="cluster">
                      <CommuteModeSelect id={commute.id} mode={commute.mode} label={label} />
                      <RemoveCommute id={commute.id} label={label} />
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
          <p className="tiny soft" style={{ marginTop: 10 }}>
            Dis comment tu as fait un trajet : le vélo et le tram ont chacun leur durée. Retire un trajet faussé par un arrêt en route.
          </p>
        </Panel>
        <Panel id="itineraires" title="Itinéraires Google" span={12}>
          {!routesAllowed ? (
            <Empty>Les itinéraires Google sont coupés sur ce serveur (SYLAS_GOOGLE_ROUTES_URL=off).</Empty>
          ) : !routes.connected ? (
            <div className="stack">
              <p>
                Pour un trajet que tu n&apos;as pas encore fait, Google peut estimer la durée porte à porte. Rien ne part tant que tu
                n&apos;as pas branché ta clé ; ensuite, seules les deux adresses d&apos;un trajet que tu demandes partent chez Google.
              </p>
              <div>
                <DialogButton label="Brancher Google" title="Brancher les itinéraires Google" keepOpen>
                  <ConnectRoutesForm defaultQuota={DEFAULT_MONTHLY_QUOTA} maxQuota={MAX_MONTHLY_QUOTA} />
                </DialogButton>
              </div>
            </div>
          ) : (
            <div className="stack">
              <p>
                Branché. <b>{routes.callsThisMonth}</b> appel{routes.callsThisMonth > 1 ? "s" : ""} ce mois-ci sur {routes.monthlyQuota} au
                plus.
              </p>
              {estimates.length > 0 && (
                <ul className="list" aria-label="Estimations de Google">
                  {estimates.map((e) => (
                    <li key={`${e.fromPlaceId}-${e.toPlaceId}-${e.mode}`}>
                      <b>{pair(e.fromPlaceId, e.toPlaceId)}</b> <span className="tiny soft">{COMMUTE_MODE_LABELS[e.mode]}</span> ·{" "}
                      {formatCommute(e.seconds)}
                      {e.meters !== null && ` · ${formatDistance(e.meters)}`}{" "}
                      <span className="tiny soft">estimé le {formatDay(localDate(e.fetchedAt))}</span>
                    </li>
                  ))}
                </ul>
              )}
              {withAddress.length < 2 ? (
                <Empty>Donne une adresse à deux lieux au moins pour demander une estimation.</Empty>
              ) : (
                <EstimateRouteForm places={withAddress.map((p) => ({ id: p.id, name: p.name }))} />
              )}
              <div>
                <DisconnectRoutes />
              </div>
            </div>
          )}
        </Panel>
        <Panel id="iphone" title="Mesure automatique par l'iPhone" span={12}>
          <p>
            Ton iPhone prévient SYLAS quand tu pars d&apos;un lieu et quand tu y arrives. Une fois réglé, tu n&apos;y penses plus : rien à
            ouvrir, rien à confirmer. SYLAS ne reçoit que le nom du lieu, jamais ta position.
          </p>
          <details style={{ marginTop: 10 }}>
            <summary className="btn small">Comment le régler (une fois par lieu)</summary>
            <ol className="steps" style={{ marginTop: 10 }}>
              <li>
                Crée un jeton de portée « Trajets » dans <Link href="/reglages/raccourcis">Réglages › Raccourcis</Link>.
              </li>
              <li>
                App Raccourcis → Automatisation → « + » → « Arrivée » → choisis l&apos;adresse du lieu → « Exécuter immédiatement », sans
                notification.
              </li>
              <li>
                Action « Obtenir le contenu de l&apos;URL » : URL <code className="mono">{endpoint}</code>, méthode POST, en-tête{" "}
                <code className="mono">Authorization</code> = <code className="mono">Bearer</code> + le jeton, corps JSON avec{" "}
                <code className="mono">lieu</code> = le nom du lieu tel qu&apos;il est écrit ici, et <code className="mono">sens</code> ={" "}
                <code className="mono">arrivee</code>.
              </li>
              <li>
                Refais la même automatisation avec « Départ » et <code className="mono">sens</code> = <code className="mono">depart</code>.
              </li>
            </ol>
          </details>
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
      </div>
    </div>
  );
}
