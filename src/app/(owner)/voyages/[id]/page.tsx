import Link from "@/components/link";
import { notFound } from "next/navigation";
import type { CSSProperties } from "react";
import { formatDay, formatDayLong, formatDue } from "@/components/format";
import { AddMenu, DialogButton } from "@/components/add-menu";
import { Empty, Panel } from "@/components/hud";
import {
  ChecklistButton,
  CoverButton,
  EdgePhotosNotice,
  JournalEditor,
  RereadPhotosButton,
  StopActions,
  StopForm,
  TransactionLinkButton,
  TripEditForm,
} from "@/components/memory/trip-forms";
import { addDays, localDate } from "@/lib/time";
import { formatCents, formatSignedCents } from "@/domains/finances/format";
import { ticketLabel } from "@/domains/halloffame/format";
import { listTickets } from "@/domains/halloffame/tickets";
import { isClosed } from "@/domains/tasks/tasks";
import { countriesByName, countryName, destinationPlace } from "@/domains/travel/countries";
import { contactsForDestinations } from "@/domains/crm/geography";
import { isModuleEnabled } from "@/lib/modules/settings";
import { countdown, formatDateRange, nightsBetween, PLACE_KIND_LABELS, TRIP_STATUS_LABELS } from "@/domains/travel/format";
import { budgetInEuroCents, budgetShare, formatMoney, formatRate } from "@/domains/travel/money";
import { listTripPhotos } from "@/domains/travel/photos";
import { listPlaces } from "@/domains/travel/places";
import { companionCandidates, tripCompanions } from "@/domains/travel/companions";
import { getTrip, tripChecklist, tripMentions, tripSpending } from "@/domains/travel/trips";
import { SOURCE_STATE_LABELS, SPORT_PLACE_KM, tripImported, tripSources, tripSport } from "@/domains/travel/trip-sources";
import { formatDistance, formatDuration, sportLabel } from "@/domains/sport/format";
import { CompanionForm, RemoveCompanion } from "@/components/travel/companion-forms";
import { immichStatus } from "@/connectors/photos-accounts";
import { getKeyring, getPool } from "@/server/runtime";
import { requireOwnerPage } from "@/server/session";
import { FicheButton, FicheHost } from "@/components/today/fiche-dialog";

export const metadata = { title: "Voyage" };

const PHOTOS_SHOWN = 60;

/**
 * Fiche d'un voyage (lot 6) : itinéraire, billets, budget et dépenses
 * reliées, checklist, photos d'Immich et carnet.
 */
/** « Lisbonne, Portugal » → ville et pays ; « Portugal » seul → le pays. */
export default async function TripPage({ params }: { params: Promise<{ id: string }> }) {
  await requireOwnerPage();
  const { id } = await params;
  const pool = getPool();
  const today = localDate();
  const trip = await getTrip(pool, id, today);
  if (!trip) notFound();
  const [spending, checklist, photos, tickets, places, immich, mentions] = await Promise.all([
    tripSpending(pool, id, today),
    tripChecklist(pool, id),
    listTripPhotos(pool, id, PHOTOS_SHOWN),
    listTickets(pool, { tripId: id }, today),
    listPlaces(pool),
    immichStatus(pool),
    tripMentions(pool, id),
  ]);
  // V7 C9 : les contacts dont une adresse actuelle correspond à une étape ou à la destination (module Contacts allumé).
  const nearby = (await isModuleEnabled(pool, "crm"))
    ? await contactsForDestinations(pool, [
        ...trip.itinerary.map((stop) => ({ city: stop.city ?? (stop.kind === "city" ? stop.name : null), countryCode: stop.countryCode })),
        ...(trip.destination ? [destinationPlace(trip.destination)] : []),
      ])
    : null;
  // Atlas, fonction D : les accompagnants viennent du carnet ; module Contacts éteint, rien n'en est lu.
  const companions = nearby ? { list: await tripCompanions(pool, id), people: await companionCandidates(pool) } : null;
  // Atlas, lot 16 : le sport pendant le voyage (par les dates) et l'état de chaque source. Sur place ou non : la trace
  // d'une séance est comparée aux étapes (décision d'Alex) ; il n'en sort qu'un verdict, jamais une coordonnée.
  const [sport, imported, financesOn, hallOfFameOn, mailsOn] = await Promise.all([
    tripSport(pool, trip, today, { keyring: getKeyring(), stops: trip.itinerary }),
    tripImported(pool, id),
    isModuleEnabled(pool, "finances"),
    isModuleEnabled(pool, "hall-of-fame"),
    isModuleEnabled(pool, "mails"),
  ]);
  const sources = tripSources({
    imported,
    immich,
    photos: trip.photos,
    modules: { finances: financesOn, sport: sport.state !== "off", crm: nearby !== null, hallOfFame: hallOfFameOn, mails: mailsOn },
    tickets: tickets.length,
    mailTickets: tickets.filter((t) => t.source === "mail").length,
    linkedExpenses: spending.linked.length,
    suggestedExpenses: spending.suggestions.length,
    workouts: sport.state === "ready" ? sport.totals.count : null,
    companions: companions ? new Set(companions.list.map((c) => c.personId)).size : 0,
  });
  const countries = countriesByName();
  const dated = Boolean(trip.startsOn && trip.endsOn);
  const nights = dated ? nightsBetween(trip.startsOn!, trip.endsOn!) : 0;
  const edgeSide = (count: number, day: string) => (count > 0 ? { count, day, dayLabel: formatDayLong(day) } : null);
  const edgeBefore = dated ? edgeSide(trip.edgePhotos.before, addDays(trip.startsOn!, -1)) : null;
  const edgeAfter = dated ? edgeSide(trip.edgePhotos.after, addDays(trip.endsOn!, 1)) : null;
  // Les dépenses sont en euros (celles du compte) ; le budget se compare à elles en euros, au taux noté s'il est dans une autre monnaie.
  const budget = { cents: trip.budgetCents, currency: trip.currency, rate: trip.fxRate };
  const budgetEuros = budgetInEuroCents(budget);
  const share = budgetShare(spending.spentCents, budget);

  return (
    <div className="stack">
      <div className="row" style={{ alignItems: "flex-end", flexWrap: "wrap" }}>
        <div>
          <p className="mono tiny muted">
            <Link href="/voyages">Voyages</Link> / {TRIP_STATUS_LABELS[trip.status]}
          </p>
          <h1 className="page-title detail-title">{trip.title}</h1>
          <div className="cluster">
            <span className="chip">{TRIP_STATUS_LABELS[trip.status]}</span>
            {dated && (
              <span className="chip">
                {formatDateRange(trip.startsOn!, trip.endsOn!)} · {nights} nuit{nights > 1 ? "s" : ""}
              </span>
            )}
            {trip.status === "upcoming" && trip.startsOn && <span className="chip">Départ {countdown(today, trip.startsOn)}</span>}
            {(trip.status === "upcoming" || trip.status === "ongoing") && trip.startsOn && (
              <FicheButton fiche={`voyage:${trip.id}`} className="btn small">
                Fiche du départ
              </FicheButton>
            )}
            {trip.destination && <span className="chip">{trip.destination}</span>}
            {trip.trek && <span className="chip">Trek</span>}
            {trip.countries.map((c) => (
              <span key={c} className="chip">
                {countryName(c)}
              </span>
            ))}
          </div>
        </div>
        <div className="cluster">
          <DialogButton label="Modifier le voyage" title="Modifier le voyage" subtitle={trip.title} wide>
            <TripEditForm
              trip={{
                id: trip.id,
                title: trip.title,
                destination: trip.destination,
                startsOn: trip.startsOn,
                endsOn: trip.endsOn,
                budgetCents: trip.budgetCents,
                currency: trip.currency,
                fxRate: trip.fxRate,
                fxOn: trip.fxOn,
                trek: trip.trek,
              }}
              today={today}
            />
          </DialogButton>
          <AddMenu
            entries={[
              {
                id: "ajouter-etape",
                label: "Une étape",
                title: "Ajouter une étape",
                wide: true,
                content: (
                  <StopForm
                    tripId={trip.id}
                    places={places.map((p) => ({ id: p.id, label: `${p.name}${p.countryCode ? ` (${countryName(p.countryCode)})` : ""}` }))}
                    countries={countries}
                  />
                ),
              },
              ...(companions
                ? [
                    {
                      id: "ajouter-accompagnant",
                      label: "Un accompagnant",
                      title: "Noter un accompagnant",
                      content: (
                        <CompanionForm
                          tripId={trip.id}
                          people={companions.people}
                          stops={trip.itinerary.map((stop) => ({ id: stop.id, name: stop.name }))}
                        />
                      ),
                    },
                  ]
                : []),
            ]}
          />
        </div>
      </div>
      {trip.coverAssetId && (
        // eslint-disable-next-line @next/next/no-img-element -- l'image vient d'Immich par une route privée : next/image n'apporte rien ici
        <img
          className="cover"
          src={`/api/voyages/photos/${trip.coverAssetId}?taille=apercu`}
          alt={`Photo de couverture du voyage « ${trip.title} »`}
        />
      )}
      <div className="g">
        <Panel id="itineraire" title="Itinéraire" aside={<b>{trip.itinerary.length}</b>} span={7}>
          {trip.itinerary.length === 0 ? (
            <Empty>Aucune étape. Ajoute les villes du voyage ; pour un voyage passé, les photos d&apos;Immich les ajoutent seules.</Empty>
          ) : (
            <ol className="list" style={{ gap: 10 }}>
              {trip.itinerary.map((stop, index) => (
                <li key={stop.id} className="stack" style={{ gap: 2 }}>
                  <div className="row" style={{ flexWrap: "wrap" }}>
                    <span>
                      {index + 1}. {stop.name}
                      <span className="tiny soft">
                        {" "}
                        · {PLACE_KIND_LABELS[stop.kind]}
                        {stop.countryCode ? ` · ${countryName(stop.countryCode)}` : ""}
                      </span>
                    </span>
                    <StopActions
                      tripId={trip.id}
                      stopId={stop.id}
                      label={stop.name}
                      first={index === 0}
                      last={index === trip.itinerary.length - 1}
                    />
                  </div>
                  <p className="tiny soft" style={{ margin: 0 }}>
                    {stop.arriveOn ? `du ${formatDay(stop.arriveOn)}` : "dates à préciser"}
                    {stop.leaveOn && stop.leaveOn !== stop.arriveOn ? ` au ${formatDay(stop.leaveOn)}` : ""}
                    {stop.latitude === null ? " · sans coordonnées (pas de pin)" : ""}
                    {stop.notes ? ` · ${stop.notes}` : ""}
                  </p>
                </li>
              ))}
            </ol>
          )}
          {mentions.length > 0 && (
            <p className="tiny soft" style={{ margin: "12px 0 0" }}>
              Nommés dans les notes, sans être des étapes :{" "}
              {mentions.map((m, index) => (
                <span key={m.id}>
                  {index > 0 && ", "}
                  <Link href={`/voyages/lieux/${m.id}`}>{m.name}</Link>
                </span>
              ))}
              .
            </p>
          )}
        </Panel>

        <Panel id="billets" title="Billets et réservations" aside={<b>{tickets.length}</b>} span={5}>
          {tickets.length === 0 ? (
            <Empty>
              Aucun billet. Une réservation reçue par mail se range d&apos;un clic ; sinon,{" "}
              <Link href="/hall-of-fame/billets">ajoute-la</Link>.
            </Empty>
          ) : (
            <ul className="list" style={{ gap: 8 }}>
              {tickets.map((t) => (
                <li key={t.id} className="row">
                  <Link href={`/hall-of-fame/billets#billet-${t.id}`}>{t.title}</Link>
                  <span className="mono tiny">
                    {ticketLabel(t.category)} · {formatDay(t.startsOn)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Panel>

        {companions && (
          <Panel id="accompagnants" title="Accompagnants" aside={<b>{new Set(companions.list.map((c) => c.personId)).size}</b>} span={5}>
            {companions.list.length === 0 ? (
              <Empty>Personne de noté. Un mail, une photo ou un événement commun ne suffisent pas : c&apos;est toi qui le dis.</Empty>
            ) : (
              <ul className="list" style={{ gap: 6 }}>
                {companions.list.map((c) => (
                  <li key={c.id} className="row" style={{ flexWrap: "wrap" }}>
                    <span>
                      <Link href={`/contacts/${c.personId}`}>{c.name}</Link>
                      <span className="tiny soft">
                        {" "}
                        · {c.stopName ? `l'étape ${c.stopName}` : "tout le voyage"} · confirmé le {formatDay(c.confirmedOn)}
                      </span>
                    </span>
                    <RemoveCompanion tripId={trip.id} id={c.id} name={c.name} />
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        )}

        {nearby && (
          <Panel id="contacts-sur-place" title="Contacts sur place" aside={<b>{nearby.length}</b>} span={5}>
            {nearby.length === 0 ? (
              <Empty>Aucun contact n&apos;a d&apos;adresse dans les villes ou les pays de ce voyage.</Empty>
            ) : (
              <ul className="list" style={{ gap: 8 }}>
                {nearby.map((c) => (
                  <li key={c.id} className="stack" style={{ gap: 2 }}>
                    <Link href={`/contacts/${c.id}?fiche=geographique`}>{c.name}</Link>
                    <span className="tiny muted">{c.reason}</span>
                    <span className="cluster">
                      <Link className="btn small" href={`/messages?contact=${c.id}`}>
                        Préparer un message<span className="sr"> : {c.name}</span>
                      </Link>
                      <Link className="btn small" href={`/contacts/${c.id}?onglet=agenda#ajouter-rendez-vous`}>
                        Proposer un rendez-vous<span className="sr"> : {c.name}</span>
                      </Link>
                    </span>
                  </li>
                ))}
              </ul>
            )}
            <p className="tiny muted" style={{ marginTop: 8 }}>
              D&apos;après leurs adresses actuelles : rien ne dit qu&apos;ils seront là à ces dates, et rien n&apos;est partagé avec les
              autres voyageurs.
            </p>
          </Panel>
        )}

        <Panel id="budget" title="Budget" aside={<b>{formatCents(spending.spentCents)}</b>} span={5}>
          <div className="stack" style={{ gap: 8 }}>
            {trip.budgetCents === null ? (
              <p className="tiny soft">Pas de budget prévu (Modifier le voyage).</p>
            ) : budgetEuros === null ? (
              <p className="tiny">
                {formatCents(spending.spentCents)} dépensés · {formatMoney(trip.budgetCents, trip.currency)} prévus.{" "}
                <span className="soft">
                  Pas de taux noté pour cette monnaie : le budget ne se compare pas aux dépenses, qui sont en euros (Modifier le voyage).
                </span>
              </p>
            ) : (
              <>
                <p className="tiny">
                  {formatCents(spending.spentCents)} dépensés sur {formatCents(budgetEuros)} prévus
                  {spending.spentCents > budgetEuros ? ` · ${formatCents(spending.spentCents - budgetEuros)} de dépassement` : ""}
                </p>
                {trip.currency !== "EUR" && trip.fxRate !== null && (
                  <p className="tiny soft" style={{ margin: 0 }}>
                    Budget de {formatMoney(trip.budgetCents, trip.currency)}, converti au taux que tu as noté (
                    {formatRate(trip.currency, trip.fxRate)}
                    {trip.fxOn ? `, le ${formatDay(trip.fxOn)}` : ""}). Les dépenses sont en euros, converties par ta banque le jour de
                    l&apos;achat.
                  </p>
                )}
                {share !== null && (
                  <div className="bar" role="img" aria-label={`${share} % du budget dépensé`}>
                    <span style={{ "--value": `${share}%` } as CSSProperties} />
                  </div>
                )}
              </>
            )}
            {spending.linked.length > 0 && (
              <ul className="list" style={{ gap: 6 }}>
                {spending.linked.map((t) => (
                  <li key={t.itemId} className="row">
                    <span>
                      <Link href={`/finances/transactions/${t.itemId}`}>{t.title}</Link>
                      <span className="tiny soft"> · {formatDay(t.bookedOn)}</span>
                      {spending.shared[t.itemId] && (
                        <span className="tiny soft">
                          {" "}
                          · aussi dans{" "}
                          {spending.shared[t.itemId]!.map((other, index) => (
                            <span key={other.id}>
                              {index > 0 && ", "}
                              <Link href={`/voyages/${other.id}#budget`}>{other.title}</Link>
                            </span>
                          ))}
                        </span>
                      )}
                    </span>
                    <span className="cluster">
                      <span className="mono tiny">{formatSignedCents(t.amountCents)}</span>
                      <TransactionLinkButton tripId={trip.id} transactionId={t.itemId} label={t.title} linked />
                    </span>
                  </li>
                ))}
              </ul>
            )}
            {spending.suggestions.length > 0 && (
              <details>
                <summary className="btn small">
                  {spending.suggestions.length} dépense{spending.suggestions.length > 1 ? "s" : ""} pendant le voyage, à relier ?
                </summary>
                <ul className="list" style={{ gap: 6, marginTop: 8 }}>
                  {spending.suggestions.map((t) => (
                    <li key={t.itemId} className="row">
                      <span>
                        {t.title}
                        <span className="tiny soft"> · {formatDay(t.bookedOn)}</span>
                      </span>
                      <span className="cluster">
                        <span className="mono tiny">{formatSignedCents(t.amountCents)}</span>
                        <TransactionLinkButton tripId={trip.id} transactionId={t.itemId} label={t.title} linked={false} />
                      </span>
                    </li>
                  ))}
                </ul>
              </details>
            )}
          </div>
        </Panel>

        {sport.state === "ready" && sport.workouts.length > 0 && (
          <Panel id="sport" title="Sport pendant le voyage" aside={<b>{sport.totals.count}</b>} span={12}>
            <p className="tiny" style={{ margin: 0 }}>
              {sport.totals.count} séance{sport.totals.count > 1 ? "s" : ""} sur {sport.totals.days} jour{sport.totals.days > 1 ? "s" : ""}
              {sport.totals.durationSeconds > 0 ? ` · ${formatDuration(sport.totals.durationSeconds)}` : ""}
              {sport.totals.distanceM > 0 ? ` · ${formatDistance(sport.totals.distanceM)}` : ""}
              {sport.totals.elevationGainM > 0 ? ` · ${sport.totals.elevationGainM} m de dénivelé` : ""}
              {sport.totals.onSite ? ` · ${sport.totals.onSite} sur place` : ""}
            </p>
            <ul className="list" style={{ gap: 6, marginTop: 8 }}>
              {sport.workouts.map((w) => (
                <li key={w.id} className="row" style={{ flexWrap: "wrap" }}>
                  <span>
                    <Link href={`/sport/seances/${w.id}`}>{w.title}</Link>
                    <span className="tiny soft">
                      {" "}
                      · {sportLabel(w.sport)} · {formatDay(w.day)}
                      {w.place?.state === "on_site"
                        ? ` · sur place, près de ${w.place.stop}${w.place.km >= 1 ? ` (à ${w.place.km} km)` : ""}`
                        : w.place?.state === "elsewhere"
                          ? " · hors des étapes"
                          : w.hasTrack
                            ? " · avec trace"
                            : w.indoor
                              ? " · en salle"
                              : ""}
                    </span>
                  </span>
                  <span className="mono tiny">
                    {[
                      w.durationSeconds ? formatDuration(w.durationSeconds) : null,
                      w.distanceM ? formatDistance(w.distanceM) : null,
                      w.elevationGainM ? `${w.elevationGainM} m D+` : null,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </span>
                </li>
              ))}
            </ul>
            <p className="tiny soft" style={{ margin: "8px 0 0" }}>
              Rapprochées par les dates (du {formatDay(sport.from)} au {formatDay(sport.to)}, heure de Bruxelles). « Sur place » : la trace
              de la séance passe à moins de {SPORT_PLACE_KM} km d&apos;une étape située ; « hors des étapes » : à plus. Sans trace (salle,
              séance saisie à la main) ou sans étape située, SYLAS ne sait pas et ne dit rien. La trace n&apos;est lue que pour cette
              comparaison ; rien n&apos;est écrit dans Sport.
            </p>
          </Panel>
        )}

        <Panel id="checklist" title="Checklist" aside={<b>{checklist.filter((t) => !isClosed(t.status)).length} à faire</b>} span={7}>
          {checklist.length === 0 ? (
            <Empty>Aucune tâche reliée au voyage.</Empty>
          ) : (
            <ul className="list" style={{ gap: 8 }}>
              {checklist.map((task) => {
                const due = task.dueOn ? formatDue(task.dueOn, task.dueTime, today) : null;
                return (
                  <li key={task.id} className="row">
                    <Link href={`/taches/${task.id}`}>{isClosed(task.status) ? <s>{task.title}</s> : task.title}</Link>
                    <span className="mono tiny">{isClosed(task.status) ? "Fait" : (due?.label ?? "")}</span>
                  </li>
                );
              })}
            </ul>
          )}
          {dated && trip.status !== "past" && (
            <div style={{ marginTop: 12 }}>
              <ChecklistButton tripId={trip.id} />
              {trip.trek && (
                <p className="tiny soft" style={{ marginTop: 6 }}>
                  C&apos;est un trek : la checklist type ajoute aussi la liste de sac (les lignes « Sac : … »). Ce qui y est déjà n&apos;est
                  pas doublé.
                </p>
              )}
            </div>
          )}
        </Panel>

        <Panel id="photos" title="Photos" aside={<b>{trip.photos}</b>} span={12}>
          <div className="stack">
            {!dated ? (
              <Empty>Les photos se rattachent par leurs dates : donne des dates au voyage.</Empty>
            ) : photos.length === 0 ? (
              <Empty>
                {immich.connected
                  ? trip.photosSyncedAt
                    ? "Aucune photo dans Immich à ces dates."
                    : "Les photos de ces dates arrivent au prochain passage du connecteur Immich."
                  : "Immich n'est pas branché (Réglages › Photos)."}
              </Empty>
            ) : (
              <ul className="photos">
                {photos.map((photo) => (
                  <li key={photo.assetId} data-cover={photo.assetId === trip.coverAssetId ? "" : undefined}>
                    {/* eslint-disable-next-line @next/next/no-img-element -- vignette d'Immich par une route privée */}
                    <img
                      src={`/api/voyages/photos/${photo.assetId}?taille=vignette`}
                      alt={`${photo.video ? "Vidéo" : "Photo"} du ${formatDay(photo.localDay)}${photo.city ? ` à ${photo.city}` : ""}`}
                      loading="lazy"
                      width={112}
                      height={112}
                    />
                    {photo.assetId !== trip.coverAssetId && (
                      <span className="photo-tag">
                        <CoverButton tripId={trip.id} assetId={photo.assetId} label={`photo du ${formatDay(photo.localDay)}`} />
                      </span>
                    )}
                  </li>
                ))}
              </ul>
            )}
            {trip.photos > photos.length && (
              <p className="tiny soft">
                Les {photos.length} premières sur {trip.photos}
                {immich.publicUrl ? (
                  <>
                    {" "}
                    · <a href={immich.publicUrl}>tout voir dans Immich</a>
                  </>
                ) : null}
                .
              </p>
            )}
            {/* Toujours rendu quand le voyage est daté : après « Finir le voyage le… »,
                les photos au bord disparaissent, et la confirmation doit rester. */}
            {dated && (
              <EdgePhotosNotice tripId={trip.id} startsOn={trip.startsOn!} endsOn={trip.endsOn!} before={edgeBefore} after={edgeAfter} />
            )}
            {dated && <RereadPhotosButton tripId={trip.id} />}
          </div>
        </Panel>

        <Panel
          id="carnet"
          title="Carnet de voyage"
          aside={<b>{trip.journalSource === "alex" ? "Écrit" : trip.journalSource === "claude" ? "Brouillon" : "Vide"}</b>}
          span={12}
        >
          <JournalEditor tripId={trip.id} text={trip.journal} source={trip.journalSource} />
          {!trip.journal && trip.status !== "past" && (
            <p className="tiny soft">
              À la fin du voyage, Claude écrit un brouillon à partir des étapes, des photos, des billets et des dépenses.
            </p>
          )}
        </Panel>

        <Panel id="sources" title="Sources de ce voyage" span={12}>
          <ul className="list" style={{ gap: 6 }}>
            {sources.map((source) => (
              <li key={source.id} className="row" style={{ flexWrap: "wrap" }} data-source={source.id} data-state={source.state}>
                <span>
                  <b>{source.label}</b>
                  <span className="tiny soft"> · {source.detail}</span>
                </span>
                <span className="cluster tiny">
                  <span className="chip">{SOURCE_STATE_LABELS[source.state]}</span>
                  {source.href && (
                    <Link href={source.href}>
                      {source.state === "ready" ? "Ouvrir" : "Régler"}
                      <span className="sr"> : {source.label}</span>
                    </Link>
                  )}
                </span>
              </li>
            ))}
          </ul>
          <p className="tiny soft" style={{ margin: "8px 0 0" }}>
            Le voyage se lit avec les seuls exports ; chaque autre source l&apos;enrichit quand elle est branchée. Les mails et
            l&apos;agenda ne sont lus ici que par les billets déjà rangés.
          </p>
        </Panel>
      </div>
      <FicheHost kinds={["voyage"]} />
    </div>
  );
}
