import { AddMenu, DialogButton } from "@/components/add-menu";
import Link from "@/components/link";
import { SourceLinks } from "@/components/transform/source-links";
import { notFound, redirect } from "next/navigation";
import { z } from "zod";
import { formatAgo, formatDateTime, formatDay, formatDayLong } from "@/components/format";
import { Avatar, ContextChip, Empty, LinkButton, Panel, TabLinks, Tag } from "@/components/hud";
import { FavoriteButton } from "@/components/crm/favorite-button";
import { LinkManager } from "@/components/items/link-manager";
import { PersonPhoto } from "@/components/crm/person-photo";
import { PersonForm } from "@/components/crm/person-form";
import { CompletionQueue, UndoFieldChange } from "@/components/crm/completion-queue";
import { listFieldChanges, listQueue } from "@/domains/crm/completion";
import { PersonGeography } from "@/components/crm/person-geography";
import { NetworkGraph } from "@/components/crm/network-graph";
import { personNetwork } from "@/domains/crm/network";
import { LEVEL_LABEL, UNKNOWN_LABEL } from "@/domains/crm/network-proximity";
import { ADDRESS_KIND_LABEL, addressKind, addressRows, formatAddress, knownCities, mapsUrl } from "@/domains/crm/geography";
import { baseMapStatus } from "@/domains/travel/map-files";
import { mapDirectory } from "@/lib/env";
import { LinkedinField } from "@/components/crm/linkedin";
import {
  DeleteInteractionButton,
  DeletePersonButton,
  InteractionForm,
  MessageSuggestion,
  RelationshipForm,
  RemoveRelationshipButton,
} from "@/components/crm/person-actions";
import { LinkActions, LinkForm } from "@/components/crm/link-editor";
import { SkillEditor } from "@/components/crm/skill-editor";
import { listSkills } from "@/domains/crm/skills";
import { AffiliationForm, EndAffiliation } from "@/components/crm/affiliations";
import { FactValue, PersonFacts } from "@/components/crm/person-facts";
import { PersonPrivate } from "@/components/crm/person-private";
import { PersonProfiles, ProfileValue } from "@/components/crm/person-profiles";
import { RelationStatsPanel } from "@/components/crm/relation-stats";
import { listFacts } from "@/domains/crm/person-facts";
import { PERSON_FIELDS } from "@/domains/crm/person-fields";
import { PLATFORM_INFO } from "@/domains/crm/profiles";
import { Changes } from "@/components/crm/changes";
import { Gifts } from "@/components/crm/gifts";
import { cadenceLabel } from "@/domains/crm/touch-rules";
import { SuggestionCard, TouchCard } from "@/components/crm/touch-card";
import { suggestionView, touchView } from "@/components/crm/touch-view";
import { CHANGE_KINDS, personChanges, type ChangeKind } from "@/domains/crm/changes";
import { GIFT_LEAD_DAYS, giftIdeaLines, giftLeadDays, listGifts, ownShare, shareableSummary } from "@/domains/crm/gifts";
import { listTouches, suggestTouches } from "@/domains/crm/touch";
import { isBloodLink } from "@/domains/crm/family";
import { periodText } from "@/domains/crm/known-links";
import { listContexts } from "@/lib/contexts/contexts";
import { listLinks } from "@/lib/items/links";
import { RELATIONS, RELATION_IDS } from "@/lib/items/relations";
import { addDays, localDate, startOfLocalDay } from "@/lib/time";
import { CIRCLE_CONTEXTS } from "@/domains/calendar/circles";
import { personEvents } from "@/domains/calendar/event-links";
import { PersonEventForm } from "@/components/crm/person-events";
import { formatBirthday, INTERACTION_KINDS, nextBirthday, RELATIONSHIP_KINDS } from "@/domains/crm/format";
import { listInteractions } from "@/domains/crm/interactions";
import { photoOf } from "@/domains/crm/photos";
import { getPerson } from "@/domains/crm/people";
import { isFavorite, listContactLists, listsOfPerson, searchDirectory } from "@/domains/crm/directory";
import { GENERIC_ROLE_TYPE } from "@/domains/crm/catalog";
import { MergeWithButton } from "@/components/crm/merge-with";
import { TiesEditor } from "@/components/crm/ties";
import { directoryFilter, directorySearch, type DirectoryParams } from "@/domains/crm/directory-query";
import { listAffiliations, listIdentities, listPersonLinks, listPersonRoles, listRelationTypes } from "@/domains/crm/identities";
import { listMerges, personHistory, personProjectContexts } from "@/domains/crm/merge";
import { CircleToggles, UndoMergeButton } from "@/components/crm/duplicates";
import { EVENT_LABELS, type EventType } from "@/lib/events/catalog";
import { isProjectContext, projectContexts } from "@/lib/contexts/projects";
import { listRelationships } from "@/domains/crm/relationships";
import { getTask, isClosed } from "@/domains/tasks/tasks";
import { getKeyring, getPool } from "@/server/runtime";
import { isModuleEnabled } from "@/lib/modules/settings";
import { threadsForPerson } from "@/domains/messages/threads";
import {
  ACTIVITY_PERIODS,
  ACTIVITY_TYPES,
  filterActivity,
  personActivity,
  type ActivityPeriod,
  type ActivityType,
} from "@/domains/crm/activity";
import { encounterDraft, recentEncounters } from "@/domains/crm/encounters";
import { ActivityList, EncounterHighlights } from "@/components/crm/person-activity";
import { EncounterButton } from "@/components/crm/encounter-dialog";
import { PhoneButton } from "@/components/crm/phone-dialog";
import { requireOwnerPage } from "@/server/session";

export const metadata = { title: "Contact" };

const SYNC_LABEL: Record<string, string> = {
  local: "Dans SYLAS seulement",
  synced: "Synchronisée avec iCloud",
  pending_create: "Création en cours d'envoi vers iCloud",
  pending_update: "Modification en cours d'envoi vers iCloud",
  pending_delete: "Suppression en cours d'envoi vers iCloud",
};

const CHANGE_ORIGIN = { auto: "complété seul", confirmed: "confirmé", corrected: "corrigé", noted: "noté" } as const;
/** « Adresse personnelle », « Adresse professionnelle », ou le libellé libre de la fiche. */
const addressLabel = (label: string | null) => {
  const kind = addressKind(label);
  return kind === "autre" && label ? `Adresse (${label})` : `Adresse ${ADDRESS_KIND_LABEL[kind].toLowerCase()}`;
};

/** Les trois vues de la fiche (C4) ; seule la vue Basique a des onglets. */
const VIEWS = { basique: "Basique", relationnelle: "Relationnelle", geographique: "Géographique" } as const;
type View = keyof typeof VIEWS;
const TABS = {
  apercu: "Aperçu",
  activite: "Activité",
  relation: "Relation",
  echanges: "Échanges",
  agenda: "Agenda",
  organisations: "Organisations",
  notes: "Notes",
  taches: "Tâches",
  fichiers: "Fichiers",
  details: "Détails",
} as const;
type Tab = keyof typeof TABS;
const VIEW_ICONS: Record<View, string> = { basique: "◧", relationnelle: "⋈", geographique: "◎" };

function sourceHref(kind: string, id: string): string {
  if (kind === "mail") return `/mails/${id}`;
  if (kind === "event") return `/agenda/evenements/${id}`;
  return `/elements/${id}`;
}

/** Échanges à venir (rendez-vous) et passés, par rapport à l'heure de la requête. */
function splitByNow<T extends { occurredAt: Date }>(list: T[]): { upcoming: T[]; past: T[] } {
  const now = Date.now();
  return { upcoming: list.filter((x) => x.occurredAt.getTime() > now), past: list.filter((x) => x.occurredAt.getTime() <= now) };
}

/**
 * Fiche d'une personne : coordonnées (celles d'iCloud), suivi propre au CRM,
 * historique des échanges et des changements, relation à entretenir et cadeaux,
 * relations, tâches ouvertes.
 */
export default async function PersonPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<
    DirectoryParams & {
      "rendez-vous"?: string;
      fiche?: string;
      onglet?: string;
      depuis?: string;
      "activite-type"?: string;
      "activite-periode"?: string;
      "activite-projet"?: string;
      changements?: string;
    }
  >;
}) {
  await requireOwnerPage();
  const { id } = await params;
  const query = await searchParams;
  const pool = getPool();
  const person = await getPerson(pool, id);
  if (!person) notFound();
  // Une ancienne notification de rendez-vous mène à la préparation, qui a sa page (V7, étape 10C).
  if (query["rendez-vous"] && z.uuid().safeParse(query["rendez-vous"]).success)
    redirect(`/agenda/evenements/${query["rendez-vous"]}/preparer`);
  const today = localDate();
  const photo = await photoOf(pool, id);
  const financesOn = await isModuleEnabled(pool, "finances");
  const back = directorySearch(query).toString();
  // Venue de l'annuaire (même sans filtre) : la fiche montre ses voisins et sait y revenir.
  const fromDirectory = back.length > 0 || query.depuis === "annuaire";
  const carry = back || (fromDirectory ? "depuis=annuaire" : "");
  const view: View = query.fiche && query.fiche in VIEWS ? (query.fiche as View) : "basique";
  const tab: Tab = query.onglet && query.onglet in TABS ? (query.onglet as Tab) : "apercu";
  const [
    interactions,
    relationships,
    links,
    contexts,
    events,
    merges,
    history,
    projectIds,
    favorite,
    neighbours,
    affiliations,
    declaredLinks,
    suggestedLinks,
    relationTypes,
    skills,
    roles,
    threads,
    activityData,
    draft,
    recent,
    questions,
    fieldChanges,
    [touch = null],
    facts,
    profiles,
    groups,
    memberOf,
  ] = await Promise.all([
    listInteractions(pool, id, 60),
    listRelationships(pool, id),
    listLinks(pool, id),
    listContexts(pool),
    // Plan unique 03 : ses rendez-vous (invitée, ou reliée dans SYLAS), sur un an de part et d'autre.
    personEvents(pool, id, startOfLocalDay(addDays(today, -365)), startOfLocalDay(addDays(today, 366)), 8),
    // Plan unique 35 : fusions, historique de la fiche (sans contenu) et projets où elle apparaît.
    listMerges(pool, id),
    personHistory(pool, id, 20),
    personProjectContexts(pool, id),
    isFavorite(pool, id),
    // La liste des voisins (C4) : les mêmes critères que l'annuaire d'où l'on vient, jamais une autre recherche.
    fromDirectory ? searchDirectory(pool, { ...directoryFilter(query), limit: 200 }) : Promise.resolve(null),
    listAffiliations(pool, { personId: id }),
    listPersonLinks(pool, id),
    listPersonLinks(pool, id, { suggestions: true }),
    listRelationTypes(pool),
    listSkills(pool, id),
    listPersonRoles(pool, id),
    // V7 C5 : les conversations reliées à la fiche, si le module Messages est allumé.
    isModuleEnabled(pool, "messages").then((on) => (on ? threadsForPerson(pool, getKeyring(), id, 12) : [])),
    // V7 C6 : la chronologie, la lecture de la rencontre (agenda, messages comptés) et les rencontres proches à rejoindre.
    personActivity(pool, id),
    encounterDraft(pool, id),
    recentEncounters(pool, startOfLocalDay(addDays(today, -14)), startOfLocalDay(addDays(today, 2))),
    // V7 08B : les questions de la file commune qui concernent cette fiche (trois au plus), et ses compléments.
    listQueue(pool, { personId: id, limit: 3 }),
    listFieldChanges(pool, id),
    // V7 10C : le rappel de cette relation, s'il est actif.
    listTouches(pool, { personId: id, today }),
    // V7 14A : détails complémentaires et profils (la rubrique privée, elle, ne se lit qu'à l'ouverture).
    listFacts(pool, id),
    listIdentities(pool, id),
    // 2 janvier 2027 : ses groupes (listes manuelles de l'annuaire), et ceux où la ranger.
    listContactLists(pool).then((lists) => lists.filter((l) => l.kind === "manual")),
    listsOfPerson(pool, id),
  ]);
  // Le surnom montré à côté du nom : le principal, sinon le premier noté.
  const nickname = facts.find((f) => f.field === "nickname")?.value ?? null;
  const currentRoles = roles.filter((r) => r.validation === "validated" && !r.endedOn);
  // Les anciennes relations (sans sens) sont déjà dans `relationships` : ici, les liens déclarés, puis ceux à valider.
  const validatedLinks = declaredLinks.filter((l) => l.origin === "link");
  const personLinks = [...validatedLinks, ...suggestedLinks];
  // V7 C9 : la vue Géographique lit les adresses actuelles et les villes déjà connues de SYLAS (aucun géocodage).
  const geography =
    view === "geographique"
      ? await Promise.all([knownCities(pool), baseMapStatus(mapDirectory())]).then(([cities, base]) => ({
          rows: addressRows(person.addresses, cities),
          mapReady: base.installed,
        }))
      : null;
  // V7 C10 : la vue Relationnelle centrée sur la personne, toi identifiable, premier degré d'abord.
  const network =
    view === "relationnelle"
      ? await Promise.all([personNetwork(pool, person.id), searchDirectory(pool, { limit: 500, sort: "name" })]).then(
          ([graph, everyone]) =>
            graph
              ? { graph, people: everyone.people.filter((p) => p.id !== person.id).map((p) => ({ id: p.id, label: p.displayName })) }
              : null,
        )
      : null;
  // Un projet auquel Alex l'a reliée compte aussi, même sans tâche ni rendez-vous en commun.
  const projects = contexts.filter(
    (c) =>
      isProjectContext(c) && (projectIds.includes(c.id) || c.id === person.contextId || currentRoles.some((r) => r.contextId === c.id)),
  );
  // Le cercle de la personne préremplit la casquette d'un nouveau rendez-vous ; dans deux cercles, Alex choisit.
  const circles = (Object.keys(CIRCLE_CONTEXTS) as (keyof typeof CIRCLE_CONTEXTS)[]).filter((c) => person.tags.includes(c));
  const circleContext = circles.length === 1 ? CIRCLE_CONTEXTS[circles[0]!] : null;
  const taskLinks = links.filter((l) => l.item.kind === "task" && !l.item.archived);
  const openTasks = (await Promise.all(taskLinks.map((l) => getTask(pool, l.item.id, today)))).filter(
    (t): t is NonNullable<typeof t> => Boolean(t) && !isClosed(t!.status),
  );
  const birthday = person.birthday ? nextBirthday(person.birthday, today) : null;
  // V7 10C : l'onglet Relation (rythme, cadeaux) et l'historique des changements, lus seulement quand on les ouvre.
  const changeKind = (query.changements ?? "") in CHANGE_KINDS ? (query.changements as ChangeKind) : null;
  const relation =
    view === "basique" && tab === "relation"
      ? await Promise.all([
          touch ? null : suggestTouches(pool, { personId: id }),
          listGifts(pool, { personId: id }),
          giftLeadDays(pool, [id]),
          isModuleEnabled(pool, "finances"),
        ])
      : null;
  const changes = view === "basique" && tab === "activite" ? await personChanges(pool, id, changeKind) : null;
  const { upcoming, past } = splitByNow(interactions);

  // Les liens de la fiche gardent l'annuaire d'où l'on vient (retour, voisins) ; ils changent la vue ou l'onglet.
  const here = (patch: { fiche?: string; onglet?: string }) => {
    const next = new URLSearchParams(carry);
    const fiche = "fiche" in patch ? patch.fiche : view === "basique" ? undefined : view;
    const onglet = "onglet" in patch ? patch.onglet : tab === "apercu" ? undefined : tab;
    if (fiche) next.set("fiche", fiche);
    if (fiche === undefined && onglet) next.set("onglet", onglet);
    const qs = next.toString();
    return `/contacts/${person.id}${qs ? `?${qs}` : ""}`;
  };
  const backHref = `/contacts${back ? `?${back}` : ""}#carte-${person.id}`;
  const phone = person.phones[0]?.value;
  const email = person.emails[0]?.value;
  const documents = links.filter((l) => l.item.kind === "document" && !l.item.archived);
  const contextLabel = (cid: string | null) => (cid ? (contexts.find((c) => c.id === cid)?.label ?? cid) : null);

  const coordinates = (
    <Panel id="coordonnees" title="Coordonnées">
      <ul className="list" style={{ gap: 8 }}>
        {person.emails.map((e) => (
          <li key={`mail-${e.value}`} className="row">
            <span className="muted">{e.label ?? "mail"}</span>
            <a href={`mailto:${e.value}`}>{e.value}</a>
          </li>
        ))}
        {person.phones.map((p) => (
          <li key={`tel-${p.value}`} className="row">
            <span className="muted">{p.label ?? "téléphone"}</span>
            <a href={`tel:${p.value.replace(/[^\d+]/g, "")}`} className="mono">
              {p.value}
            </a>
          </li>
        ))}
        {person.addresses.map((a, i) => (
          <li key={`adr-${i}`} className="row" style={{ alignItems: "flex-start" }}>
            <span className="muted">{addressLabel(a.label)}</span>
            <span style={{ textAlign: "right" }}>
              {formatAddress(a)}
              <br />
              <a className="tiny" href={mapsUrl(a)} target="_blank" rel="noopener noreferrer">
                Ouvrir dans Google Maps<span className="sr"> : {addressLabel(a.label)}</span>
              </a>
            </span>
          </li>
        ))}
        {person.linkedinUrl && (
          <li className="row">
            <span className="muted">LinkedIn</span>
            <a href={person.linkedinUrl} target="_blank" rel="noreferrer noopener">
              Profil LinkedIn
            </a>
          </li>
        )}
        {profiles.map((p) => (
          <li key={p.id} className="row">
            <span className="muted">{PLATFORM_INFO[p.platform].label}</span>
            <ProfileValue profile={p} />
          </li>
        ))}
        {person.languages.length > 0 && (
          <li className="row">
            <span className="muted">Langues</span>
            <span>{person.languages.join(", ")}</span>
          </li>
        )}
        {person.birthday && birthday && (
          <li className="row">
            <span className="muted">Anniversaire</span>
            <span>
              {formatBirthday(person.birthday)}
              <span className="mono tiny muted">
                {" "}
                · {birthday.inDays === 0 ? "aujourd'hui" : `dans ${birthday.inDays} j`}
                {/* L'âge seulement si l'année est connue : jamais inventé. */}
                {birthday.age ? ` (${birthday.age} ans)` : ""}
              </span>
            </span>
          </li>
        )}
      </ul>
      {person.emails.length + person.phones.length + person.addresses.length === 0 && !person.birthday && (
        <Empty>Ni adresse, ni téléphone, ni anniversaire.</Empty>
      )}
      <div style={{ marginTop: 12 }}>
        <LinkedinField personId={person.id} url={person.linkedinUrl} />
      </div>
    </Panel>
  );

  // Seulement ce qui est rempli : aucun champ vide ne réclame d'attention.
  const aboutPanel = facts.length > 0 && (
    <Panel id="a-savoir" title="À savoir" aside={<Link href={here({ onglet: "details" })}>Tout voir</Link>}>
      <ul className="list" style={{ gap: 8 }}>
        {facts.slice(0, 8).map((f) => (
          <li key={f.id} className="row">
            <span className="muted">{PERSON_FIELDS[f.field].label}</span>
            <span style={{ textAlign: "right", overflowWrap: "anywhere" }}>
              <FactValue fact={f} />
            </span>
          </li>
        ))}
      </ul>
    </Panel>
  );

  const interactionList = (list: typeof past) => (
    <ul className="list" style={{ gap: 6 }}>
      {list.map((x) => (
        <li key={x.id} className="row">
          <span style={{ minWidth: 0 }}>
            <span className="chip">{INTERACTION_KINDS[x.kind]}</span>{" "}
            {x.source ? (
              <Link href={sourceHref(x.source.kind, x.source.id)}>{x.source.title}</Link>
            ) : (
              <span style={{ whiteSpace: "pre-wrap" }}>{x.note}</span>
            )}
          </span>
          <span className="cluster">
            <span className="mono tiny muted">{formatDateTime(x.occurredAt)}</span>
            {!x.source && <DeleteInteractionButton id={x.id} />}
          </span>
        </li>
      ))}
    </ul>
  );

  const activityType = (query["activite-type"] ?? "") in ACTIVITY_TYPES ? (query["activite-type"] as ActivityType) : null;
  const activityPeriod = (query["activite-periode"] ?? "") in ACTIVITY_PERIODS ? (query["activite-periode"] as ActivityPeriod) : null;
  const projectOptions = contexts.filter((c) => isProjectContext(c) && !c.archived_at).map((c) => ({ id: c.id, label: c.label }));
  const activityProject = projectOptions.some((p) => p.id === query["activite-projet"]) ? query["activite-projet"]! : null;
  const activityPanel = (all: boolean) => {
    const filtered = all
      ? filterActivity(activityData.facts, { type: activityType, period: activityPeriod, contextId: activityProject })
      : activityData.facts;
    // Dix faits au plus avant « Voir plus ».
    const shown = all ? filtered : filtered.slice(0, 10);
    return (
      <Panel id="activite" title="Activité" aside={<b>{activityData.facts.length}</b>}>
        <div className="stack">
          <EncounterHighlights lastEncounter={activityData.lastEncounter} lastExchange={activityData.lastExchange} />
          <div className="cluster">
            <EncounterButton
              personId={person.id}
              personName={person.displayName}
              candidates={draft.candidates.map((c) => ({
                eventId: c.eventId,
                occurrenceStart: c.start.toISOString(),
                end: c.end.toISOString(),
                title: c.title,
                location: c.location,
                contextId: c.contextId,
                allDay: c.allDay,
                others: c.others,
              }))}
              messages={draft.messages.map((m) => ({ ...m, lastAt: m.lastAt.toISOString() }))}
              recent={recent.map((r) => ({
                id: r.id,
                occurredAt: r.occurredAt.toISOString(),
                place: r.place,
                reason: r.reason,
                people: r.people.map((p) => p.name),
              }))}
              projects={projectOptions}
            />
          </div>
          {activityData.upcoming.length > 0 && (
            <section aria-labelledby="activite-a-venir">
              <h3 id="activite-a-venir" className="lbl tiny">
                À venir
              </h3>
              <ActivityList facts={activityData.upcoming} contextLabel={contextLabel} />
            </section>
          )}
          {all && (
            <form className="cluster activity-filters" method="get" aria-label="Filtrer l'activité">
              <input type="hidden" name="onglet" value="activite" />
              <label className="field">
                <span>Type</span>
                <select className="select" name="activite-type" defaultValue={activityType ?? ""}>
                  <option value="">Tous</option>
                  {Object.entries(ACTIVITY_TYPES).map(([value, t]) => (
                    <option key={value} value={value}>
                      {t.label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="field">
                <span>Période</span>
                <select className="select" name="activite-periode" defaultValue={activityPeriod ?? ""}>
                  <option value="">Tout</option>
                  <option value="30j">30 jours</option>
                  <option value="6m">6 mois</option>
                  <option value="1a">1 an</option>
                </select>
              </label>
              <label className="field">
                <span>Projet</span>
                <select className="select" name="activite-projet" defaultValue={activityProject ?? ""}>
                  <option value="">Tous</option>
                  {projectOptions.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.label}
                    </option>
                  ))}
                </select>
              </label>
              <button type="submit" className="btn small">
                Filtrer
              </button>
            </form>
          )}
          {shown.length === 0 ? (
            <Empty>
              {activityData.facts.length === 0
                ? "Aucune activité connue : mails, messages, rendez-vous et rencontres apparaissent ici d'eux-mêmes."
                : "Rien pour ces filtres."}
            </Empty>
          ) : (
            <ActivityList facts={shown} contextLabel={contextLabel} personId={person.id} />
          )}
          {!all && activityData.facts.length > shown.length && (
            <p className="row-end">
              <LinkButton href={here({ onglet: "activite" })}>Voir plus ({activityData.facts.length})</LinkButton>
            </p>
          )}
        </div>
      </Panel>
    );
  };

  // Un même mail relevé deux fois (reçu, puis réponse liée) n'apparaît qu'une fois : on garde une ligne par source.
  const seenMails = new Set<string>();
  const recentMails = past.filter((x) => {
    if (x.kind !== "mail_received" && x.kind !== "mail_sent") return false;
    const key = x.source?.id ?? x.id;
    if (seenMails.has(key)) return false;
    seenMails.add(key);
    return true;
  });
  const notedMessages = past.filter((x) => x.kind === "message");
  const exchangesPanel = (
    <Panel id="echanges" title="Échanges" aside={<b>{past.length}</b>}>
      <div className="stack">
        {upcoming.length > 0 && (
          <>
            <p className="lbl tiny">À venir</p>
            {interactionList(upcoming)}
          </>
        )}
        <section aria-labelledby="conversations-titre">
          <h3 id="conversations-titre" className="lbl tiny">
            Conversations
          </h3>
          {threads.length === 0 ? (
            <Empty>Aucune conversation reliée à cette fiche.</Empty>
          ) : (
            <ul className="conversation-band" aria-label={`Conversations avec ${person.displayName}`}>
              {threads.map((t) => (
                <li key={t.id}>
                  <Link href={`/messages?fil=${t.id}`}>
                    <span className="lbl tiny">{t.kind === "direct" ? "Direct" : "Groupe"}</span>
                    <strong className="truncate">{t.title || t.platform}</strong>
                    <span className="tiny muted">
                      {t.platform}
                      {t.lastMessageAt ? ` · ${formatAgo(t.lastMessageAt)}` : ""}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>
        <section aria-labelledby="derniers-mails-titre">
          <h3 id="derniers-mails-titre" className="lbl tiny">
            Derniers mails
          </h3>
          {recentMails.length === 0 ? (
            <Empty>Aucun mail relevé avec cette personne.</Empty>
          ) : (
            interactionList(recentMails.slice(0, tab === "echanges" ? 200 : 5))
          )}
        </section>
        {notedMessages.length > 0 && (
          <section aria-labelledby="messages-notes-titre">
            <h3 id="messages-notes-titre" className="lbl tiny">
              Messages notés
            </h3>
            {interactionList(notedMessages.slice(0, tab === "echanges" ? 200 : 5))}
          </section>
        )}
        <p className="row-end">
          <LinkButton href={"/messages?contact=" + person.id}>Messages de ce contact</LinkButton>
        </p>
      </div>
    </Panel>
  );

  const meetingsPanel = (
    <Panel id="rendez-vous" title="Rendez-vous" aside={<b>{events.upcoming.length}</b>}>
      <div className="stack">
        {events.upcoming.length === 0 && events.past.length === 0 ? (
          <Empty>Aucun rendez-vous où cette personne est invitée ou reliée.</Empty>
        ) : (
          <ul className="list" style={{ gap: 4 }}>
            {[...events.upcoming, ...(tab === "agenda" ? events.past : [])].map((e) => (
              <li key={`${e.id}-${e.start.toISOString()}`} className="row">
                <Link href={`/agenda/evenements/${e.id}`}>{e.title}</Link>
                <span className="mono tiny muted">
                  {e.allDay ? formatDayLong(localDate(e.start)) : formatDateTime(e.start)} · {e.how}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Panel>
  );

  const tasksPanel = (
    <Panel id="taches" title="Tâches ouvertes" aside={<b>{openTasks.length}</b>}>
      {openTasks.length === 0 ? (
        <Empty>Aucune tâche ouverte reliée à cette personne.</Empty>
      ) : (
        <ul className="list" style={{ gap: 6 }}>
          {openTasks.map((t) => (
            <li key={t.id}>
              <Link href={`/taches/${t.id}`}>{t.title}</Link>
              {t.dueOn && <span className="mono tiny muted"> · {formatDay(t.dueOn)}</span>}
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );

  const organisationsPanel = (
    <Panel id="organisations" title="Organisations" aside={<b>{affiliations.length}</b>}>
      {affiliations.length === 0 && !person.organization ? (
        <Empty>Aucune organisation connue.</Empty>
      ) : (
        <ul className="list" style={{ gap: 6 }}>
          {affiliations.map((a) => (
            <li key={a.id} className="row">
              <span>
                <Link href={`/contacts/organisations/${a.organizationId}`}>{a.organization}</Link>
                {a.role && <span className="soft"> · {a.role}</span>}
              </span>
              <span className="tiny muted">
                {a.status === "current" ? "en cours" : a.status === "past" ? "ancienne" : "non confirmée"}
                {a.startedOn ? ` · depuis ${a.startedOn}` : ""}
                {a.endedOn ? ` · jusqu'au ${a.endedOn}` : ""}
              </span>
              {tab === "organisations" && a.status === "current" && (
                <EndAffiliation id={a.id} label={[a.role, a.organization].filter(Boolean).join(", ")} today={today} />
              )}
            </li>
          ))}
          {affiliations.length === 0 && person.organization && (
            <li className="row">
              <span>
                {person.organizationId ? (
                  <Link href={`/contacts/organisations/${person.organizationId}`}>{person.organization}</Link>
                ) : (
                  person.organization
                )}
              </span>
              <span className="tiny muted">d&apos;après la fiche</span>
            </li>
          )}
        </ul>
      )}
      <p className="tiny muted" style={{ marginTop: 8 }}>
        Une organisation entre dans l&apos;annuaire des organisations quand elle est reliée à un projet, depuis sa page.
      </p>
    </Panel>
  );

  const followPanel = (
    <Panel id="suivi" title="Suivi">
      <ul className="list" style={{ gap: 8 }}>
        <li className="row">
          <span className="muted">Dernier échange</span>
          <span>{formatAgo(person.lastInteractionAt)}</span>
        </li>
        <li className="row">
          <span className="muted">Prendre des nouvelles</span>
          <span>
            {touch ? cadenceLabel(touch.days) : "pas de rappel"}
            {touch && (
              <span className="mono tiny muted">
                {" "}
                ·{" "}
                {touch.state === "paused"
                  ? "suspendu"
                  : touch.state === "due"
                    ? "à reprendre"
                    : `prochain rappel ${formatDay(touch.dueOn!)}`}
              </span>
            )}{" "}
            · <Link href={here({ onglet: "relation" })}>régler</Link>
          </span>
        </li>
        {person.giftIdeas && (
          <li className="row">
            <span className="muted">Idées cadeaux</span>
            <span style={{ whiteSpace: "pre-wrap" }}>{person.giftIdeas}</span>
          </li>
        )}
        {person.customFields.map((f) => (
          <li key={f.label} className="row">
            <span className="muted">{f.label}</span>
            <span style={{ whiteSpace: "pre-wrap" }}>{f.value}</span>
          </li>
        ))}
        <li className="row">
          <span className="muted">Synchronisation</span>
          <span>
            {SYNC_LABEL[person.syncState]}
            {person.addressBookName ? ` · carnet « ${person.addressBookName} »` : ""}
          </span>
        </li>
      </ul>
    </Panel>
  );

  const relationTab = relation && (
    <div className="stack">
      <Panel id="entretenir" title="Garder le contact">
        {touch ? (
          <TouchCard touch={touchView(touch)} showName={false} />
        ) : (
          relation[0]?.map((s) => <SuggestionCard key={s.personId} suggestion={suggestionView(s)} showName={false} />)
        )}
      </Panel>
      <Panel id="message" title="Préparer un message">
        <MessageSuggestion personId={person.id} defaultOccasion={birthday && birthday.inDays <= 1 ? "birthday" : "keep_in_touch"} />
      </Panel>
      <Panel id="cadeaux" title="Cadeaux" aside={<b>{relation[1].length}</b>}>
        {birthday && (
          <p className="tiny muted" style={{ marginBottom: 12 }}>
            Anniversaire {birthday.inDays === 0 ? "aujourd'hui" : `dans ${birthday.inDays} jour${birthday.inDays > 1 ? "s" : ""}`}
            {birthday.age ? ` (${birthday.age} ans)` : ", année de naissance inconnue"}.
          </p>
        )}
        <Gifts
          personId={person.id}
          gifts={relation[1].map((g) => ({ ...g, ownShare: ownShare(g), summary: shareableSummary(g) }))}
          ideas={giftIdeaLines(person.giftIdeas)}
          lead={relation[2].get(person.id) ?? null}
          defaultLead={GIFT_LEAD_DAYS}
          financesOn={relation[3]}
        />
      </Panel>
      <Panel id="statistiques" title="Repères">
        <RelationStatsPanel personId={person.id} />
      </Panel>
    </div>
  );

  const changesPanel = changes && (
    <Panel id="changements" title="Changements" aside={<b>{changes.length}</b>}>
      <TabLinks
        label="Genre de changement"
        tabs={[null, ...(Object.keys(CHANGE_KINDS) as ChangeKind[])].map((k) => ({
          href: `${here({ onglet: "activite" })}${k ? `&changements=${k}` : ""}#changements`,
          label: k ? CHANGE_KINDS[k].label : "Tous",
          current: k === changeKind,
        }))}
      />
      <Changes personId={person.id} changes={changes.map((c) => ({ ...c, learnedOn: localDate(new Date(c.learnedAt)) }))} today={today} />
    </Panel>
  );

  const circlesPanel = (
    <Panel id="cercles" title="Cercles et projets" aside={<b>{projects.length}</b>}>
      <CircleToggles personId={person.id} tags={person.tags} />
      <p className="lbl tiny" style={{ marginTop: 12 }}>
        Projets
      </p>
      {projects.length === 0 ? (
        <Empty>Reliée à aucun projet : une tâche, un rendez-vous ou un sponsor de projet relié à elle l&apos;y fait apparaître.</Empty>
      ) : (
        <ul className="cluster" aria-label="Projets de la personne" style={{ listStyle: "none", padding: 0, margin: 0 }}>
          {projects.map((c) => (
            <li key={c.id}>
              <Link className="chip" href={`/projets/${c.id}`}>
                {c.label}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );

  const historyPanel = (
    <Panel id="historique" title="Historique de la fiche" aside={<b>{history.length}</b>}>
      {merges.length > 0 && (
        <ul className="list" style={{ gap: 6, marginBottom: 12 }} aria-label="Fusions">
          {merges.map((m) => (
            <li key={m.id} className="row" style={{ flexWrap: "wrap" }}>
              <span>
                « {m.mergedName} » fusionnée ici <span className="mono tiny muted">· {formatDateTime(m.createdAt)}</span>
                {m.remoteDelete && <span className="tiny muted"> · supprimée d&apos;iCloud</span>}
              </span>
              {m.undoneAt ? <span className="tiny muted">annulée</span> : <UndoMergeButton id={m.id} label={m.mergedName} />}
            </li>
          ))}
        </ul>
      )}
      {fieldChanges.length > 0 && (
        <ul className="list" style={{ gap: 6, marginBottom: 12 }} aria-label="Compléments et corrections de la fiche">
          {fieldChanges.map((c) => (
            <li key={c.id} className="row" style={{ flexWrap: "wrap" }}>
              <span>
                {c.label}
                {(c.oldValue || c.newValue) &&
                  ` : ${c.oldValue ? `« ${c.oldValue} »` : "vide"} → ${c.newValue ? `« ${c.newValue} »` : "vide"}`}{" "}
                <span className="mono tiny muted">
                  · {CHANGE_ORIGIN[c.origin]}
                  {c.source === "mail" && c.sourceItemId ? (
                    <>
                      {" "}
                      d&apos;après{" "}
                      <Link href={`/mails/${c.sourceItemId}`}>un mail{c.sourceDate ? ` du ${formatDay(c.sourceDate)}` : ""}</Link>
                    </>
                  ) : null}{" "}
                  · {formatDateTime(new Date(c.at))}
                </span>
              </span>
              {c.undoneAt ? (
                <span className="tiny muted">annulé</span>
              ) : c.field === "addresses" ? null : (
                <UndoFieldChange id={c.id} label={`${c.label} « ${c.newValue ?? ""} »`} />
              )}
            </li>
          ))}
        </ul>
      )}
      {history.length === 0 ? (
        <Empty>Aucun événement enregistré pour cette fiche.</Empty>
      ) : (
        <ol className="list" style={{ gap: 6 }} aria-label="Événements de la fiche, du plus récent au plus ancien">
          {history.map((h, i) => (
            <li key={i} className="row">
              <span>{EVENT_LABELS[h.type as EventType] ?? h.type}</span>
              <time className="mono tiny muted" dateTime={h.at.toISOString()}>
                {formatDateTime(h.at)}
              </time>
            </li>
          ))}
        </ol>
      )}
      <p className="row-end">
        <LinkButton href="/contacts/doublons">Chercher des doublons</LinkButton>
      </p>
    </Panel>
  );

  const linksPanel = (
    <Panel id="liens" title="Liens" aside={<b>{links.length}</b>}>
      <SourceLinks itemId={person.id} only="messages" />
      <LinkManager
        itemId={person.id}
        links={links.map((l) => ({
          linkId: l.linkId,
          label: l.label,
          item: { id: l.item.id, title: l.item.title, kind: l.item.kind, archived: l.item.archived },
        }))}
        relations={RELATION_IDS.filter((r) => r !== "member_of").map((r) => ({ id: r, label: RELATIONS[r].label }))}
      />
    </Panel>
  );

  const editPanel = (
    <details className="panel" id="modifier">
      <summary className="lbl" style={{ cursor: "pointer" }}>
        <span>Modifier la fiche</span>
      </summary>
      <div style={{ marginTop: 12 }} className="stack">
        <PersonForm
          nickname={nickname}
          person={{
            id: person.id,
            givenName: person.givenName,
            familyName: person.familyName,
            organization: person.organization,
            jobTitle: person.jobTitle,
            emails: person.emails,
            phones: person.phones,
            addresses: person.addresses,
            birthday: person.birthday,
            notes: person.notes,
            contextId: person.contextId,
            tags: person.tags,
            important: person.important,
            keepInTouchDays: person.keepInTouchDays,
            giftIdeas: person.giftIdeas,
            customFields: person.customFields,
            languages: person.languages,
          }}
          contexts={contexts.map((c) => ({ id: c.id, label: c.label }))}
          icloudAvailable={person.source === "icloud"}
          syncedEditable={person.editable}
        />
        <hr className="divider" />
        <DeletePersonButton id={person.id} name={person.displayName} icloud={person.source === "icloud"} />
      </div>
    </details>
  );

  const basic: Record<Tab, React.ReactNode> = {
    apercu: (
      <div className="person-overview">
        <div className="stack">
          {coordinates}
          {aboutPanel}
          {activityPanel(false)}
        </div>
        <div className="stack">
          {questions.items.length > 0 && (
            <Panel id="a-completer" title="À compléter" aside={<b>{questions.total}</b>}>
              <CompletionQueue items={questions.items} showPerson={false} label="Questions sur cette fiche" empty="Rien à compléter." />
              {questions.total > questions.items.length && (
                <p className="row-end">
                  <LinkButton href="/contacts/a-completer">Toute la file</LinkButton>
                </p>
              )}
            </Panel>
          )}
          {exchangesPanel}
          {meetingsPanel}
          {organisationsPanel}
          {tasksPanel}
        </div>
      </div>
    ),
    activite: (
      <div className="stack">
        {activityPanel(true)}
        {changesPanel}
        {historyPanel}
      </div>
    ),
    relation: relationTab,
    echanges: exchangesPanel,
    agenda: meetingsPanel,
    organisations: (
      <div className="stack">
        {organisationsPanel}
        <Panel id="competences" title="Compétences" aside={<b>{skills.filter((s) => !s.suggested).length}</b>}>
          <SkillEditor personId={person.id} skills={skills} />
        </Panel>
      </div>
    ),
    notes: (
      <Panel id="notes" title="Notes">
        {person.notes ? <p style={{ whiteSpace: "pre-wrap" }}>{person.notes}</p> : <Empty>Aucune note sur la fiche.</Empty>}
        <p className="tiny muted" style={{ marginTop: 8 }}>
          La note de la fiche part vers iCloud avec elle ; les notes d&apos;échanges restent dans SYLAS (onglet Activité).
        </p>
      </Panel>
    ),
    taches: (
      <div className="stack">
        {tasksPanel}
        {linksPanel}
      </div>
    ),
    fichiers: (
      <Panel id="fichiers" title="Fichiers" aside={<b>{documents.length}</b>}>
        {documents.length === 0 ? (
          <Empty>Aucun document relié à cette personne.</Empty>
        ) : (
          <ul className="list" style={{ gap: 6 }}>
            {documents.map((d) => (
              <li key={d.linkId}>
                <Link href={`/elements/${d.item.id}`}>{d.item.title}</Link>
              </li>
            ))}
          </ul>
        )}
      </Panel>
    ),
    details: (
      <div className="stack">
        <Panel id="complements" title="Détails" aside={<b>{facts.length}</b>}>
          <PersonFacts personId={person.id} facts={facts.map(({ updatedAt, ...f }) => ({ ...f, updatedOn: localDate(updatedAt) }))} />
        </Panel>
        <Panel id="profils" title="Profils" aside={<b>{profiles.length}</b>}>
          <PersonProfiles personId={person.id} profiles={profiles} />
        </Panel>
        <Panel id="prive" title="Privé">
          <PersonPrivate personId={person.id} name={person.displayName} financesOn={financesOn} />
        </Panel>
        <div className="g">
          <div className="s6">{followPanel}</div>
          <div className="s6">{circlesPanel}</div>
        </div>
        {historyPanel}
        {editPanel}
      </div>
    ),
  };

  return (
    <div className={neighbours ? "person-page with-neighbours" : "person-page"}>
      {neighbours && (
        <nav className="person-neighbours" aria-label="Résultats de l'annuaire">
          <p className="tiny muted">
            {neighbours.total} personne{neighbours.total > 1 ? "s" : ""}
          </p>
          <ul>
            {neighbours.people.map((n) => (
              <li key={n.id}>
                <Link href={`/contacts/${n.id}?${carry}`} aria-current={n.id === person.id ? "page" : undefined}>
                  <Avatar name={n.displayName} photo={n.photo} size={32} />
                  <span className="truncate">{n.displayName}</span>
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      )}
      <div className="stack person-main">
        <div className="person-header">
          <p>
            <LinkButton href={backHref} icon="back">
              Retour à l&apos;annuaire
            </LinkButton>
          </p>
          <div className="person-identity">
            <PersonPhoto personId={person.id} name={person.displayName} photo={photo.url} chosen={photo.chosen} />
            <div style={{ minWidth: 0 }}>
              <h1 className="person-name">
                {person.displayName}
                {nickname && <span className="person-nickname"> « {nickname} »</span>}
                {person.important && (
                  <span className="acc">
                    {" "}
                    ★<span className="sr"> (importante)</span>
                  </span>
                )}
              </h1>
              {(person.jobTitle || person.organization) && (
                <p className="soft">
                  {person.jobTitle}
                  {person.jobTitle && person.organization && " · "}
                  {person.organization &&
                    (person.organizationId ? (
                      <Link href={`/contacts/organisations/${person.organizationId}`}>{person.organization}</Link>
                    ) : (
                      person.organization
                    ))}
                </p>
              )}
              <div className="cluster" style={{ marginTop: 8 }}>
                {projects.map((c) => (
                  <Tag key={c.id} kind="project" color={c.color}>
                    {c.label}
                  </Tag>
                ))}
                {currentRoles
                  // Relié à un projet sans précision : l'étiquette du projet, juste avant, le dit déjà.
                  .filter((r) => !(r.typeId === GENERIC_ROLE_TYPE && r.contextId))
                  .map((r) => (
                    <Tag key={r.id} kind="relation">
                      {r.label}
                      {r.contextId ? ` · ${contextLabel(r.contextId)}` : ""}
                    </Tag>
                  ))}
                {memberOf.map((g) => (
                  <Link key={g.id} className="chip" href={`/contacts?liste=${g.id}`}>
                    {g.name}
                  </Link>
                ))}
                {person.contextLabel && !projects.some((c) => c.id === person.contextId) && (
                  <ContextChip label={person.contextLabel} color={person.contextColor} />
                )}
                {person.tags.map((t) => (
                  <Link key={t} className="chip" href={`/contacts?etiquette=${encodeURIComponent(t)}`}>
                    {t}
                  </Link>
                ))}
              </div>
            </div>
          </div>
          <div className="cluster person-actions">
            {phone ? (
              <PhoneButton
                personId={person.id}
                name={person.displayName}
                phone={phone}
                calls={past
                  .filter((x) => x.kind === "call")
                  .slice(0, 5)
                  .map((x) => ({ id: x.id, at: x.occurredAt.toISOString(), note: x.note }))}
              />
            ) : null}
            {email ? (
              <a className="btn" href={`mailto:${email}`}>
                Mail
              </a>
            ) : null}
            <Link className="btn" href={"/messages?contact=" + person.id}>
              Message
            </Link>
            <Link className="btn" href={`${here({ fiche: undefined, onglet: "agenda" })}#rendez-vous`}>
              Rendez-vous
            </Link>
            <Link className="btn" href={`${here({ fiche: undefined, onglet: "details" })}#modifier`}>
              Modifier
            </Link>
            <FavoriteButton id={person.id} favorite={favorite} />
            <DialogButton label="Liens et groupes" className="btn" title="Liens et groupes" subtitle={person.displayName} wide keepOpen>
              <TiesEditor
                personId={person.id}
                tags={person.tags}
                roles={currentRoles.map((r) => ({ id: r.id, typeId: r.typeId, label: r.label, contextId: r.contextId }))}
                groups={groups.map((g) => ({ id: g.id, label: g.name }))}
                memberOf={memberOf.map((g) => g.id)}
                projects={projectContexts(contexts.filter((c) => !c.archived_at)).map((c) => ({ id: c.id, label: c.label }))}
                roleTypes={relationTypes.map((t) => ({ id: t.id, label: t.label }))}
              />
            </DialogButton>
            <MergeWithButton id={person.id} name={person.displayName} />
            <AddMenu
              entries={[
                {
                  id: "ajouter-echange",
                  label: "Un échange",
                  title: "Noter un échange",
                  subtitle: person.displayName,
                  content: <InteractionForm personId={person.id} />,
                },
                {
                  id: "ajouter-rendez-vous",
                  label: "Un rendez-vous",
                  title: "Nouveau rendez-vous",
                  subtitle: person.displayName,
                  content: (
                    <PersonEventForm
                      personId={person.id}
                      firstName={person.givenName ?? person.displayName}
                      defaultContext={circleContext}
                      contexts={contexts.filter((c) => !c.archived_at).map((c) => ({ id: c.id, label: c.label }))}
                      today={today}
                    />
                  ),
                },
                {
                  id: "ajouter-poste",
                  label: "Un poste ou une fonction",
                  title: "Ajouter un poste ou une fonction",
                  subtitle: person.displayName,
                  wide: true,
                  content: <AffiliationForm personId={person.id} />,
                },
                {
                  id: "ajouter-lien",
                  label: "Un lien avec quelqu'un",
                  title: "Déclarer un lien",
                  subtitle: person.displayName,
                  wide: true,
                  content: (
                    <LinkForm
                      of={{ personId: person.id }}
                      name={person.displayName}
                      types={relationTypes.map((t) => ({ id: t.id, label: t.label }))}
                    />
                  ),
                },
                {
                  id: "ajouter-relation",
                  label: "Une relation simple",
                  title: "Noter une relation simple",
                  subtitle: "Sans sens ni dates",
                  content: <RelationshipForm personId={person.id} />,
                },
              ]}
            />
            <details className="more-menu">
              <summary className="btn">Plus</summary>
              <div className="more-panel">
                <Link href={`/contacts/exporter?format=vcf&portee=selection&ids=${person.id}`}>Exporter la fiche</Link>
                <Link href="/contacts/doublons">Chercher des doublons</Link>
                <Link href={`${here({ fiche: undefined, onglet: "details" })}#historique`}>Historique de la fiche</Link>
              </div>
            </details>
          </div>
        </div>

        <nav className="view-switch" aria-label="Vue de la fiche">
          {(Object.keys(VIEWS) as View[]).map((v) => (
            <Link
              key={v}
              href={here({ fiche: v === "basique" ? undefined : v, onglet: undefined })}
              aria-current={v === view ? "page" : undefined}
            >
              <span aria-hidden="true">{VIEW_ICONS[v]}</span> {VIEWS[v]}
            </Link>
          ))}
        </nav>

        {view === "basique" && (
          <>
            <TabLinks
              label="Onglets de la fiche"
              tabs={(Object.keys(TABS) as Tab[]).map((t) => ({
                href: here({ onglet: t === "apercu" ? undefined : t }),
                label: TABS[t],
                current: t === tab,
              }))}
            />
            {basic[tab]}
          </>
        )}

        {view === "relationnelle" && network && (
          <Panel id="carte-relations" title="Carte des relations" aside={<Link href="/contacts/reseau">Revenir à moi</Link>} span={12}>
            <p className="tiny muted" style={{ marginBottom: 8 }}>
              Pour toi : {network.graph.forMe.roles.length ? network.graph.forMe.roles.join(", ") : "aucun rôle déclaré"} · dans « Mon
              réseau » : {network.graph.forMe.level ? LEVEL_LABEL[network.graph.forMe.level] : UNKNOWN_LABEL}
              {network.graph.forMe.manual ? " (choisi à la main)" : ""}. Autour : ses liens connus et validés ; « Montrer ses relations »
              développe le degré suivant.
            </p>
            <NetworkGraph
              mode="person"
              centerId={person.id}
              nodes={[
                { ...network.graph.center, x: 0, y: 0 },
                {
                  ...network.graph.center,
                  id: "moi",
                  kind: "me",
                  label: "Toi",
                  initials: "A",
                  x: 0,
                  y: -400,
                  groups: [],
                  families: [],
                  projects: [],
                  detail: null,
                  reasons: [],
                },
                ...network.graph.neighbours,
              ]}
              edges={[
                {
                  id: "moi-centre",
                  a: "moi",
                  b: person.id,
                  text: `Pour toi : ${network.graph.forMe.roles.join(", ") || "aucun rôle déclaré"}`,
                  detail: `Couronne dans « Mon réseau » : ${network.graph.forMe.level ? LEVEL_LABEL[network.graph.forMe.level] : UNKNOWN_LABEL}`,
                  ended: false,
                },
                ...network.graph.edges,
              ]}
              zones={[]}
              rings={[]}
              groups={network.graph.groups}
              projects={contexts.filter(isProjectContext).map((c) => ({ id: c.id, label: c.label, color: c.color }))}
              people={network.people}
            />
          </Panel>
        )}

        {view === "relationnelle" && (
          <div className="g">
            <Panel id="relations" title="Relations" aside={<b>{relationships.length + validatedLinks.length}</b>} span={6}>
              {relationships.length + personLinks.length === 0 ? (
                <Empty>Aucune relation enregistrée.</Empty>
              ) : (
                <ul className="list" style={{ gap: 6 }}>
                  {personLinks.map((l) => (
                    <li key={l.id} className="row">
                      <span>
                        <Tag kind="relation">{l.role}</Tag>{" "}
                        <Link href={l.other.kind === "person" ? `/contacts/${l.other.id}` : `/contacts/arbre/${l.other.id}`}>
                          {l.other.label}
                        </Link>
                        {l.other.kind === "mention" && <span className="tiny muted"> (sans fiche)</span>}
                        {l.contextId && <span className="soft"> · {contextLabel(l.contextId)}</span>}
                        {(l.startedOn || l.endedOn) && <span className="tiny muted"> · {periodText(l.startedOn, l.endedOn)}</span>}
                        {l.validation === "suggested" && <span className="tiny muted"> · à valider</span>}
                      </span>
                      <LinkActions
                        endable={!isBloodLink(l.typeId)}
                        id={l.id}
                        other={l.other.label}
                        suggested={l.validation === "suggested"}
                        ended={Boolean(l.endedOn)}
                      />
                    </li>
                  ))}
                  {relationships.map((r) => (
                    <li key={r.id} className="row">
                      <span>
                        <span className="chip">{RELATIONSHIP_KINDS[r.kind]}</span>{" "}
                        <Link href={`/contacts/${r.other.id}`}>{r.other.name}</Link>
                        {r.label && <span className="soft"> · {r.label}</span>}
                      </span>
                      <RemoveRelationshipButton id={r.id} name={r.other.name} />
                    </li>
                  ))}
                </ul>
              )}
              <p className="cluster" style={{ marginTop: 8 }}>
                <Link href={`/contacts/arbre/${person.id}`}>Arbre généalogique</Link>
                <Link href={`/contacts/reseau/chemins?de=moi&vers=${person.id}`}>Qui peut me présenter ?</Link>
              </p>
            </Panel>
            <Panel id="roles" title="Rôles par projet" aside={<b>{roles.length}</b>} span={6}>
              {roles.length === 0 ? (
                <Empty>Aucun rôle dans un projet. Un lien familial ou amical existe sans projet.</Empty>
              ) : (
                <ul className="list" style={{ gap: 6 }}>
                  {roles.map((r) => (
                    <li key={r.id} className="row">
                      <span>
                        {r.label}{" "}
                        {r.contextId ? (
                          <span className="soft">· {contextLabel(r.contextId)}</span>
                        ) : (
                          <span className="soft">· hors projet</span>
                        )}
                      </span>
                      <span className="tiny muted">
                        {r.endedOn ? `terminé le ${r.endedOn}` : r.validation === "suggested" ? "à valider" : "en cours"}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
              <p className="tiny muted" style={{ marginTop: 8 }}>
                Sa place dans tes cercles et « Pourquoi ici ? » : <Link href="/contacts/reseau">Mon réseau</Link>.
              </p>
            </Panel>
          </div>
        )}

        {view === "geographique" && geography && (
          <Panel id="lieux" title="Lieux">
            <PersonGeography
              rows={geography.rows}
              mapReady={geography.mapReady}
              others={geography.rows.filter((r) => r.kind === "autre").length}
            />
            <p className="tiny soft" style={{ margin: "8px 0 0" }}>
              Où vous vous êtes rencontrés et les voyages partagés :{" "}
              <Link href={`/voyages/reseau?personne=${person.id}`}>son réseau de voyages</Link>.
            </p>
          </Panel>
        )}
      </div>
    </div>
  );
}
