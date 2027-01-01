import Link from "@/components/link";
import { notFound } from "next/navigation";
import { formatDayYear } from "@/components/format";
import { Empty, Panel } from "@/components/hud";
import { PlaceActions, PlacePresenceActions } from "@/components/memory/place-forms";
import { MergeButton, PlaceCoverPicker, PlaceOpinion, PlaceVisitForm } from "@/components/travel/place-card-forms";
import { WishDocumentsForm, WishExtrasForms, WishForm, WishPlanForm, WishTaskForm } from "@/components/travel/wish-forms";
import { localDate } from "@/lib/time";
import { countriesByName, countryName } from "@/domains/travel/countries";
import { PLACE_KIND_LABELS } from "@/domains/travel/format";
import { LINK_KIND_LABELS, travelNetwork } from "@/domains/travel/network";
import { normName } from "@/domains/travel/pin-traveler";
import { placeCard } from "@/domains/travel/place-card";
import { mergeCandidates, mergePreview } from "@/domains/travel/place-merge";
import { PLACE_PHOTO_KM, placePhotos } from "@/domains/travel/place-photos";
import { immichStatus } from "@/connectors/photos-accounts";
import { listPlaces } from "@/domains/travel/places";
import { WISH_STAGE_LABELS, wishHistory } from "@/domains/travel/wish-compare";
import { companionCandidates } from "@/domains/travel/companions";
import { wishDocumentCandidates, wishDocuments, wishExtras, wishTasks } from "@/domains/travel/wish-extras";
import { getWish, wishesCalendar } from "@/domains/travel/wishes";
import { getPool } from "@/server/runtime";
import { requireOwnerPage } from "@/server/session";

export const metadata = { title: "Lieu" };

const SOURCE_LABELS = {
  manual: "saisi à la main",
  immich: "photos d'Immich",
  booking: "réservation",
  rides: "trajets Uber et Bolt",
  pin_traveler: "Pin Traveler",
} as const;

/**
 * Fiche d'une destination (atlas) : statut, visites, voyages qui la nomment,
 * personnes associées, provenance et lieux proches. Elle se lit avec les seuls
 * exports CSV ; le carnet n'y apparaît que si le module Contacts est allumé.
 */
const MERGE_REASONS = { same_spot: "au même endroit", near: "tout près", same_name: "même nom" } as const;
const PRESENCE_LABELS = { to_confirm: "à confirmer", confirmed: "visité, sans date", wishlist: "souhait" } as const;
const plural = (n: number, one: string, many: string) => `${n} ${n > 1 ? many : one}`;

export default async function PlacePage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ fusion?: string | string[]; fusionne?: string | string[] }>;
}) {
  await requireOwnerPage();
  const pool = getPool();
  const today = localDate();
  const card = await placeCard(pool, (await params).id, today);
  if (!card) notFound();
  const { place } = card;
  const network = await travelNetwork(pool, today);
  // Les personnes de cette ville ; pour une épingle posée sur un pays, celles du pays.
  const names = new Set([normName(place.name), ...(place.city ? [normName(place.city)] : [])]);
  const people = network.links.filter(
    (l) => l.countryCode === place.countryCode && (place.kind === "country" || (l.city !== null && names.has(normName(l.city)))),
  );
  const byPerson = new Map<string, typeof people>();
  for (const link of people) byPerson.set(link.personId, [...(byPerson.get(link.personId) ?? []), link]);
  const dated = Boolean(place.firstVisitedOn && place.firstVisitedOn <= today);
  const status = dated
    ? "Visité"
    : place.presence === "confirmed"
      ? "Visité, sans date"
      : card.visits.length
        ? "Prévu"
        : place.presence === "wishlist"
          ? "Souhait"
          : place.presence === "to_confirm"
            ? "À confirmer"
            : "Sans visite";
  const wish = await getWish(pool, place.id, today);
  // Le souhait encore ouvert, comparé à l'agenda (autres voyages, longs événements) : des dates seulement.
  const fit = wish?.stage === "wish" ? await wishesCalendar(pool, [wish], today) : null;
  const wishFit = fit?.byPlace[place.id];
  // Liens et compagnons du souhait ; le carnet n'est lu que si le module Contacts est allumé (`companions` non nul).
  const extras = wish ? await wishExtras(pool, place.id) : { links: [], companions: null };
  const carnet = extras.companions ? await companionCandidates(pool) : [];
  // Les tâches qui préparent ce souhait ; null : module Tâches éteint, rien n'est lu ni montré.
  const tasks = wish ? await wishTasks(pool, place.id) : null;
  // Les documents reliés à ce souhait (jamais ceux de santé) ; null : module Documents éteint.
  const documents = wish ? await wishDocuments(pool, place.id, today) : null;
  const documentChoices = documents ? await wishDocumentCandidates(pool, place.id) : [];
  // Un lieu sans visite peut devenir un souhait ; un lieu visité ne garde que le fil de son ancien souhait.
  const wishable = !dated && place.presence !== "confirmed";
  const emptyWish = { priority: null, season: null, year: null, days: null, budgetCents: null, savedCents: null, activities: null };
  const asked = await searchParams;
  const candidates = mergeCandidates(place, card.superposed, card.nearby, await listPlaces(pool));
  const chosen = typeof asked.fusion === "string" ? asked.fusion : "";
  const preview = chosen ? await mergePreview(pool, place.id, chosen) : null;
  // Photos prises ici, relues dans les voyages ; l'image ne s'affiche que si Immich peut la servir.
  const [photos, immich] = await Promise.all([placePhotos(pool, place), immichStatus(pool)]);
  const photosReady = immich.connected && immich.enabled;
  const located = place.latitude !== null && place.longitude !== null;
  const query = located ? `${place.latitude},${place.longitude}` : "";

  return (
    <div className="stack">
      <div>
        <p className="tiny" style={{ margin: 0 }}>
          <Link href="/voyages/carte">Carte</Link> · <Link href={`/voyages/lieux#lieu-${place.id}`}>Lieux</Link>
        </p>
        <h1 className="page-title">{place.name}</h1>
        <p className="page-intro">
          {PLACE_KIND_LABELS[place.kind]}
          {place.countryCode ? ` · ${countryName(place.countryCode)}` : ""}
          {place.region ? ` · ${place.region}` : ""} · <b>{status}</b>
          {place.favorite ? " · ★ favori" : ""}
          {place.rating ? ` · ${place.rating} sur 5` : ""}
        </p>
        {photos.cover && photosReady && (
          <figure id="couverture" style={{ margin: "12px 0 0" }}>
            {/* eslint-disable-next-line @next/next/no-img-element -- photo d'Immich par une route privée */}
            <img
              src={`/api/voyages/photos/${photos.cover.assetId}?taille=apercu`}
              alt={`Photo prise à ${place.name}`}
              style={{ width: "100%", maxHeight: 360, objectFit: "cover", borderRadius: 12, display: "block" }}
            />
            <figcaption className="tiny soft">
              {photos.total} photo{photos.total > 1 ? "s" : ""} prise{photos.total > 1 ? "s" : ""} ici
              {photos.by === "position" ? ` (à moins de ${PLACE_PHOTO_KM} km)` : " (même ville, d'après Immich)"}, dans{" "}
              {photos.trips.slice(0, 3).map((trip, index) => (
                <span key={trip.id}>
                  {index > 0 && ", "}
                  <Link href={`/voyages/${trip.id}#photos`}>{trip.title}</Link>
                </span>
              ))}
              {photos.trips.length > 3 ? ` et ${photos.trips.length - 3} autre${photos.trips.length > 4 ? "s" : ""}` : ""}. Celle-ci date du{" "}
              {formatDayYear(photos.cover.day)}
              {photos.cover.favorite ? " ; c'est une favorite" : ""}
              {photos.chosen ? " ; tu l'as choisie" : ""}.
            </figcaption>
            {photos.gallery.length > 1 && (
              <PlaceCoverPicker
                id={place.id}
                name={place.name}
                photos={photos.gallery.map((p) => ({ assetId: p.assetId, day: p.day, favorite: p.favorite }))}
                coverAssetId={photos.cover.assetId}
                chosen={photos.chosen}
                total={photos.total}
              />
            )}
          </figure>
        )}
        {photos.total > 0 && !photosReady && (
          <p className="tiny soft" style={{ margin: "8px 0 0" }}>
            {photos.total} photo{photos.total > 1 ? "s" : ""} prise{photos.total > 1 ? "s" : ""} ici, mais Immich n&apos;est pas branché :{" "}
            <Link href="/reglages/photos">le brancher</Link> pour les voir.
          </p>
        )}
        {asked.fusionne && (
          <p role="status" className="tiny" style={{ margin: 0 }}>
            Les deux fiches n&apos;en font plus qu&apos;une.
          </p>
        )}
      </div>
      <div className="g">
        <Panel id="resume" title="En bref" span={5}>
          <dl className="list" style={{ gap: 6, margin: 0 }}>
            <div className="row">
              <dt>Première visite</dt>
              <dd className="mono tiny">{dated ? formatDayYear(place.firstVisitedOn!) : "pas de date"}</dd>
            </div>
            <div className="row">
              <dt>Dernière visite</dt>
              <dd className="mono tiny">{dated && place.lastVisitedOn ? formatDayYear(place.lastVisitedOn) : "pas de date"}</dd>
            </div>
            <div className="row">
              <dt>Séjours datés</dt>
              <dd className="mono tiny">{card.visits.filter((v) => v.nights !== null).length}</dd>
            </div>
            <div className="row">
              <dt>Nuits cumulées</dt>
              <dd className="mono tiny">{card.nights}</dd>
            </div>
            <div className="row">
              <dt>Position</dt>
              <dd className="mono tiny">
                {located ? `${place.latitude!.toFixed(4)}, ${place.longitude!.toFixed(4)}` : "sans coordonnées"}
              </dd>
            </div>
          </dl>
          <p className="tiny soft">
            Les nuits sont la somme des étapes datées, jamais l&apos;intervalle entre la première et la dernière visite.
          </p>
          <PlaceOpinion id={place.id} name={place.name} favorite={place.favorite} rating={place.rating} />
          {place.presence && !dated && <PlacePresenceActions id={place.id} name={place.name} presence={place.presence} />}
          {located && (
            <details style={{ marginTop: 8 }}>
              <summary className="btn small">Ouvrir ailleurs</summary>
              <p className="tiny soft" style={{ margin: "4px 0" }}>
                Ces liens envoient la position de ce lieu au service choisi, seulement si tu cliques.
              </p>
              <ul className="list" style={{ gap: 4 }}>
                <li>
                  <a
                    href={`https://maps.apple.com/?ll=${query}&q=${encodeURIComponent(place.name)}`}
                    rel="noreferrer noopener"
                    target="_blank"
                  >
                    Apple Plans
                  </a>
                </li>
                <li>
                  <a href={`https://www.google.com/maps/search/?api=1&query=${query}`} rel="noreferrer noopener" target="_blank">
                    Google Maps
                  </a>
                </li>
              </ul>
            </details>
          )}
        </Panel>

        <Panel id="visites" title="Voyages et visites" aside={<b>{card.visits.length}</b>} span={7}>
          {card.visits.length === 0 ? (
            <Empty>
              {place.presence === "confirmed"
                ? "Tu y es allé, sans date connue : aucun séjour n'est inventé."
                : "Aucune étape de voyage ne passe par ce lieu."}
            </Empty>
          ) : (
            <ul className="list" style={{ gap: 6 }}>
              {card.visits.map((v, index) => (
                <li key={`${v.tripId}-${index}`} className="row" style={{ flexWrap: "wrap" }}>
                  <Link href={`/voyages/${v.tripId}`}>{v.tripTitle}</Link>
                  <span className="mono tiny">
                    {v.arriveOn ? formatDayYear(v.arriveOn) : "sans date"}
                    {v.leaveOn && v.leaveOn !== v.arriveOn ? ` → ${formatDayYear(v.leaveOn)}` : ""}
                    {v.nights !== null ? ` · ${v.nights} nuit${v.nights > 1 ? "s" : ""}` : " · à venir"}
                  </span>
                </li>
              ))}
            </ul>
          )}
          {card.mentionedIn.length > 0 && (
            <p className="tiny soft" style={{ margin: "8px 0 0" }}>
              Nommé dans les notes de :{" "}
              {card.mentionedIn.map((t, index) => (
                <span key={t.id}>
                  {index > 0 && ", "}
                  <Link href={`/voyages/${t.id}`}>{t.title}</Link>
                </span>
              ))}{" "}
              (un lien, pas une visite).
            </p>
          )}
          <details style={{ marginTop: 8 }}>
            <summary className="btn small">Ajouter une visite à la main</summary>
            <PlaceVisitForm id={place.id} today={today} />
          </details>
        </Panel>

        {(wish || wishable) && (
          <Panel
            id="souhait"
            title={wish ? "Souhait" : "En faire un souhait"}
            aside={wish ? <b>{WISH_STAGE_LABELS[wish.stage]}</b> : undefined}
            span={12}
          >
            {wish && (
              <p className="tiny" style={{ margin: 0 }}>
                {wishHistory(wish)
                  .map((step) => `${WISH_STAGE_LABELS[step.stage]}${step.on ? ` le ${formatDayYear(step.on)}` : ""}`)
                  .join(" → ")}
                {wish.trip && (
                  <>
                    {" "}
                    · <Link href={`/voyages/${wish.trip.id}`}>Ouvrir le voyage</Link>
                  </>
                )}{" "}
                · <Link href="/voyages/souhaits">Tous les souhaits</Link>
              </p>
            )}
            {wishFit?.state === "past" && (
              <p className="tiny soft" style={{ margin: 0 }}>
                Agenda : la période visée est passée (jusqu&apos;au {formatDayYear(wishFit.window.to)}).
              </p>
            )}
            {wishFit?.state === "open" && (
              <p className="tiny" style={{ margin: 0 }} data-wish-calendar>
                Agenda (estimation) : du {formatDayYear(wishFit.window.from)} au {formatDayYear(wishFit.window.to)},{" "}
                {wishFit.takenDays === 0
                  ? "aucun jour pris"
                  : `${wishFit.takenDays} jour${wishFit.takenDays > 1 ? "s" : ""} déjà pris (${wishFit.tripDays} par d'autres voyages${
                      wishFit.eventDays === null ? "" : `, ${wishFit.eventDays} par l'agenda`
                    })`}
                .{" "}
                {wishFit.free
                  ? `Plus longue suite libre : ${wishFit.free.days} jour${wishFit.free.days > 1 ? "s" : ""}, du ${formatDayYear(wishFit.free.from)} au ${formatDayYear(wishFit.free.to)}.`
                  : "Aucun jour libre."}
                {wishFit.fits !== null && wish?.days
                  ? wish.days > 1
                    ? ` Les ${wish.days} jours voulus ${wishFit.fits ? "y tiennent" : "n'y tiennent pas"}.`
                    : ` Le jour voulu ${wishFit.fits ? "y tient" : "n'y tient pas"}.`
                  : ""}
                {fit && !fit.agendaRead ? " Module Agenda éteint : seuls les voyages sont comptés." : ""}
              </p>
            )}
            {wishable ? (
              <>
                <WishForm placeId={place.id} wish={wish ?? emptyWish} year={Number(today.slice(0, 4))} removable={Boolean(wish)} />
                {wish && <WishExtrasForms placeId={place.id} links={extras.links} companions={extras.companions} people={carnet} />}
                {wish && documents && (documents.length > 0 || documentChoices.length > 0) && (
                  <WishDocumentsForm placeId={place.id} documents={documents} candidates={documentChoices} />
                )}
                {wish && tasks && (
                  <section aria-label="Tâches du souhait" className="stack" style={{ gap: 6 }}>
                    <h3 className="tiny" style={{ margin: 0 }}>
                      À faire
                    </h3>
                    {tasks.length > 0 && (
                      <ul className="list" style={{ gap: 4 }}>
                        {tasks.map((task) => (
                          <li key={task.id} className="row">
                            <Link href={`/taches/${task.id}`}>{task.done ? <s>{task.title}</s> : task.title}</Link>
                            <span className="mono tiny">{task.done ? "Fait" : task.dueOn ? formatDayYear(task.dueOn) : ""}</span>
                          </li>
                        ))}
                      </ul>
                    )}
                    <WishTaskForm placeId={place.id} />
                    <p className="tiny soft" style={{ margin: 0 }}>
                      De vraies tâches : elles se cochent dans Tâches. Quand ce souhait devient un voyage, celles qui restent ouvertes
                      rejoignent sa checklist.
                    </p>
                  </section>
                )}
                {wish && !wish.trip && wish.stage === "wish" && <WishPlanForm placeId={place.id} today={today} />}
              </>
            ) : (
              wish?.activities && <p style={{ whiteSpace: "pre-wrap", margin: 0 }}>{wish.activities}</p>
            )}
          </Panel>
        )}

        {network.enabled && (
          <Panel id="personnes" title="Personnes" aside={<b>{byPerson.size}</b>} span={6}>
            {byPerson.size === 0 ? (
              <Empty>Personne du carnet n&apos;est associé à ce lieu.</Empty>
            ) : (
              <ul className="list" style={{ gap: 6 }}>
                {[...byPerson.entries()].map(([id, links]) => (
                  <li key={id}>
                    <Link href={`/contacts/${id}`}>{links[0]!.name}</Link>
                    <span className="tiny soft"> · {[...new Set(links.map((l) => LINK_KIND_LABELS[l.kind]))].join(", ")}</span>
                  </li>
                ))}
              </ul>
            )}
            <p className="tiny soft" style={{ margin: "8px 0 0" }}>
              <Link href={`/voyages/reseau${place.countryCode ? `?pays=${place.countryCode}` : ""}`}>Tout le réseau de ce pays</Link>
            </p>
          </Panel>
        )}

        <Panel
          id="proches"
          title="Lieux proches"
          aside={<b>{card.nearby.length + card.superposed.length}</b>}
          span={network.enabled ? 6 : 12}
        >
          {card.superposed.length > 0 && (
            <p style={{ margin: "0 0 6px" }}>
              Au même endroit :{" "}
              {card.superposed.map((p, index) => (
                <span key={p.id}>
                  {index > 0 && ", "}
                  <Link href={`/voyages/lieux/${p.id}`}>{p.name}</Link>
                </span>
              ))}
            </p>
          )}
          {card.nearby.length === 0 ? (
            <Empty>Aucun autre lieu à moins de 25 km.</Empty>
          ) : (
            <ul className="list" style={{ gap: 4 }}>
              {card.nearby.map((p) => (
                <li key={p.id} className="row">
                  <Link href={`/voyages/lieux/${p.id}`}>{p.name}</Link>
                  <span className="mono tiny">{String(p.km).replace(".", ",")} km</span>
                </li>
              ))}
            </ul>
          )}
        </Panel>

        <Panel id="provenance" title="Provenance" span={6}>
          <p style={{ margin: 0 }}>
            Source : <b>{SOURCE_LABELS[place.source]}</b>
            {card.provenance && ` · importé le ${formatDayYear(card.provenance.importedOn)}`}
          </p>
          {card.provenance ? (
            <dl className="list" style={{ gap: 4, margin: "8px 0 0" }}>
              {(
                [
                  ["Nom d'origine", card.provenance.name],
                  ["Alias", card.provenance.alias],
                  ["Rattaché à", card.provenance.parent],
                  ["Pays (libellé d'origine)", card.provenance.localCountry],
                  ["Région (libellé d'origine)", card.provenance.stateLong],
                  ["Description", card.provenance.description],
                  ["Visites comptées par la source", card.provenance.visits === null ? null : String(card.provenance.visits)],
                  [
                    "Distance au domicile indiquée par la source",
                    card.provenance.distanceFromHomeM === null
                      ? null
                      : `${Math.round(card.provenance.distanceFromHomeM / 1000)} km, à vol d'oiseau`,
                  ],
                ] as const
              )
                .filter(([, value]) => value !== null)
                .map(([label, value]) => (
                  <div key={label} className="row" style={{ flexWrap: "wrap" }}>
                    <dt className="tiny soft">{label}</dt>
                    <dd style={{ margin: 0 }}>{value}</dd>
                  </div>
                ))}
            </dl>
          ) : (
            <p className="tiny soft">Aucun libellé d&apos;origine gardé pour ce lieu.</p>
          )}
          <p className="tiny soft">Tes corrections gagnent sur la source : un réimport ne les écrase pas.</p>
        </Panel>

        {(candidates.length > 0 || chosen) && (
          <Panel id="fusion" title="Le même lieu en double ?" aside={<b>{candidates.length}</b>} span={12}>
            {candidates.length > 0 && (
              <form method="get" action={`/voyages/lieux/${place.id}#fusion`} className="cluster" style={{ alignItems: "flex-end" }}>
                <label className="field">
                  <span>Fiche à absorber dans celle-ci</span>
                  <select className="select" name="fusion" defaultValue={chosen} required>
                    <option value="">—</option>
                    {candidates.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name} ({MERGE_REASONS[c.reason]}
                        {c.km ? `, ${c.km} km` : ""})
                      </option>
                    ))}
                  </select>
                </label>
                <button type="submit" className="btn">
                  Voir l&apos;aperçu
                </button>
              </form>
            )}
            {chosen && !preview && (
              <p role="alert" className="tiny">
                Cette fiche n&apos;existe plus, ou c&apos;est la même.
              </p>
            )}
            {preview && (
              <section aria-label="Aperçu de la fusion" className="stack" style={{ gap: 6 }}>
                <p style={{ margin: 0 }}>
                  « {preview.keep.name} » est gardée ; « <Link href={`/voyages/lieux/${preview.other.id}`}>{preview.other.name}</Link> » est
                  absorbée, puis retirée.
                </p>
                {preview.otherCountry && (
                  <p role="alert" className="tiny" style={{ margin: 0 }}>
                    Les deux fiches ne sont pas dans le même pays : ce n&apos;est sans doute pas le même lieu.
                  </p>
                )}
                <ul className="list tiny" style={{ gap: 4 }}>
                  <li>
                    Passent sur la fiche gardée : {plural(preview.stops, "étape de voyage", "étapes de voyage")},{" "}
                    {plural(preview.tickets, "billet", "billets")}, {plural(preview.mentions, "mention", "mentions")}
                    {preview.tasks > 0 ? `, ${plural(preview.tasks, "tâche", "tâches")}` : ""}
                    {preview.documents > 0 ? `, ${plural(preview.documents, "document relié", "documents reliés")}` : ""}.
                  </li>
                  <li>
                    Visites après la fusion :{" "}
                    {preview.firstVisitedOn
                      ? `du ${formatDayYear(preview.firstVisitedOn)} au ${formatDayYear(preview.lastVisitedOn ?? preview.firstVisitedOn)}`
                      : preview.presence
                        ? `sans date (${PRESENCE_LABELS[preview.presence]})`
                        : "aucune"}
                    .
                  </li>
                  {preview.filled.length > 0 && <li>Cases vides remplies par l&apos;autre fiche : {preview.filled.join(", ")}.</li>}
                  {preview.kept.length > 0 && <li>Les deux fiches diffèrent, celle-ci garde les siens : {preview.kept.join(", ")}.</li>}
                </ul>
                <p className="tiny soft" style={{ margin: 0 }}>
                  La fusion ne se défait pas d&apos;un geste. Un réimport du même export ne recrée pas la fiche absorbée.
                </p>
                <MergeButton keepId={place.id} otherId={preview.other.id} otherName={preview.other.name} />
              </section>
            )}
          </Panel>
        )}

        <Panel id="modifier" title="Modifier" span={6}>
          <PlaceActions
            place={{
              id: place.id,
              name: place.name,
              kind: place.kind,
              city: place.city,
              countryCode: place.countryCode,
              latitude: place.latitude,
              longitude: place.longitude,
            }}
            countries={countriesByName()}
          />
        </Panel>
      </div>
    </div>
  );
}
