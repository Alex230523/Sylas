import Link from "next/link";
import { notFound } from "next/navigation";
import { formatAgo, formatDateTime, formatDay, formatDayLong } from "@/components/format";
import { ContextChip, Empty, Panel } from "@/components/hud";
import { LinkManager } from "@/components/items/link-manager";
import { PersonForm } from "@/components/crm/person-form";
import { LinkedinField } from "@/components/crm/linkedin";
import {
  DeleteInteractionButton,
  DeletePersonButton,
  InteractionForm,
  MessageSuggestion,
  RelationshipForm,
  RemoveRelationshipButton,
} from "@/components/crm/person-actions";
import { listContexts } from "@/lib/contexts/contexts";
import { listLinks } from "@/lib/items/links";
import { RELATIONS, RELATION_IDS } from "@/lib/items/relations";
import { addDays, localDate, startOfLocalDay } from "@/lib/time";
import { getCalendarEvent } from "@/domains/calendar/events";
import { CIRCLE_CONTEXTS } from "@/domains/calendar/circles";
import { personEvents } from "@/domains/calendar/event-links";
import { PersonEventForm } from "@/components/crm/person-events";
import { contactDueOn, formatBirthday, INTERACTION_KINDS, nextBirthday, RELATIONSHIP_KINDS } from "@/domains/crm/format";
import { listInteractions } from "@/domains/crm/interactions";
import { getPerson } from "@/domains/crm/people";
import { listMerges, personHistory, personProjectContexts } from "@/domains/crm/merge";
import { CircleToggles, UndoMergeButton } from "@/components/crm/duplicates";
import { EVENT_LABELS, type EventType } from "@/lib/events/catalog";
import { isProjectContext } from "@/lib/contexts/projects";
import { listRelationships } from "@/domains/crm/relationships";
import { getTask, isClosed } from "@/domains/tasks/tasks";
import { getPool } from "@/server/runtime";
import { requireOwnerPage } from "@/server/session";

export const metadata = { title: "Contact" };

const SYNC_LABEL: Record<string, string> = {
  local: "Dans SYLAS seulement",
  synced: "Synchronisée avec iCloud",
  pending_create: "Création en cours d'envoi vers iCloud",
  pending_update: "Modification en cours d'envoi vers iCloud",
  pending_delete: "Suppression en cours d'envoi vers iCloud",
};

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
 * historique des échanges, relations, tâches ouvertes, et la préparation d'un
 * rendez-vous quand on vient de sa notification (?rendez-vous=…).
 */
export default async function PersonPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ "rendez-vous"?: string }>;
}) {
  await requireOwnerPage();
  const { id } = await params;
  const query = await searchParams;
  const pool = getPool();
  const person = await getPerson(pool, id);
  if (!person) notFound();
  const today = localDate();
  const [interactions, relationships, links, contexts, meeting, events, merges, history, projectIds] = await Promise.all([
    listInteractions(pool, id, 60),
    listRelationships(pool, id),
    listLinks(pool, id),
    listContexts(pool),
    query["rendez-vous"] ? getCalendarEvent(pool, query["rendez-vous"]) : Promise.resolve(undefined),
    // Plan unique 03 : ses rendez-vous (invitée, ou reliée dans SYLAS), sur un an de part et d'autre.
    personEvents(pool, id, startOfLocalDay(addDays(today, -365)), startOfLocalDay(addDays(today, 366)), 8),
    // Plan unique 35 : fusions, historique de la fiche (sans contenu) et projets où elle apparaît.
    listMerges(pool, id),
    personHistory(pool, id, 20),
    personProjectContexts(pool, id),
  ]);
  const projects = contexts.filter((c) => isProjectContext(c) && (projectIds.includes(c.id) || c.id === person.contextId));
  // Le cercle de la personne préremplit la casquette d'un nouveau rendez-vous ; dans deux cercles, Alex choisit.
  const circles = (Object.keys(CIRCLE_CONTEXTS) as (keyof typeof CIRCLE_CONTEXTS)[]).filter((c) => person.tags.includes(c));
  const circleContext = circles.length === 1 ? CIRCLE_CONTEXTS[circles[0]!] : null;
  const taskLinks = links.filter((l) => l.item.kind === "task" && !l.item.archived);
  const openTasks = (await Promise.all(taskLinks.map((l) => getTask(pool, l.item.id, today)))).filter(
    (t): t is NonNullable<typeof t> => Boolean(t) && !isClosed(t!.status),
  );
  const birthday = person.birthday ? nextBirthday(person.birthday, today) : null;
  const dueOn = contactDueOn(
    person.lastInteractionAt ? localDate(person.lastInteractionAt) : null,
    person.keepInTouchDays,
    localDate(person.createdAt),
  );
  const { upcoming, past } = splitByNow(interactions);

  return (
    <div className="stack">
      <div>
        <p className="mono tiny muted">
          <Link href="/contacts">Contacts</Link> / personne
        </p>
        <h1 style={{ fontSize: 24, margin: "6px 0 8px" }}>
          {person.displayName}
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
          <span className="chip">{SYNC_LABEL[person.syncState]}</span>
          {person.addressBookName && <span className="chip">Carnet « {person.addressBookName} »</span>}
          {person.contextLabel && <ContextChip label={person.contextLabel} color={person.contextColor} />}
          {person.tags.map((t) => (
            <Link key={t} className="chip" href={`/contacts?etiquette=${encodeURIComponent(t)}`}>
              {t}
            </Link>
          ))}
          {/* Dans la rangée des puces : collé sous le titre, le lien serrait celui de l'organisation sous 24 px (WCAG 2.5.8). */}
          <Link className="chip" href={"/messages?contact=" + person.id}>
            Messages en attente de ce contact →
          </Link>
        </div>
      </div>

      {meeting && (
        <section className="panel" aria-labelledby="preparation">
          <h2 id="preparation" className="lbl">
            <span>Préparation du rendez-vous</span>
          </h2>
          <p>
            <Link href={`/agenda/evenements/${meeting.id}`}>{meeting.title}</Link> —{" "}
            <span className="mono">{formatDateTime(meeting.start)}</span>
            {meeting.location && <span className="soft"> · {meeting.location}</span>}
          </p>
          <p className="tiny muted">
            Dernier échange {formatAgo(person.lastInteractionAt)} · {openTasks.length} tâche(s) ouverte(s) avec{" "}
            {person.givenName ?? "cette personne"} ci-dessous.
          </p>
        </section>
      )}

      <div className="g">
        <Panel id="coordonnees" title="Coordonnées" span={6}>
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
            {person.linkedinUrl && (
              <li className="row">
                <span className="muted">LinkedIn</span>
                <a href={person.linkedinUrl} target="_blank" rel="noreferrer noopener">
                  Profil LinkedIn
                </a>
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
                    {birthday.age ? ` (${birthday.age} ans)` : ""}
                  </span>
                </span>
              </li>
            )}
          </ul>
          {person.emails.length + person.phones.length === 0 && !person.birthday && (
            <Empty>Ni adresse, ni téléphone, ni anniversaire.</Empty>
          )}
          {person.notes && <p style={{ whiteSpace: "pre-wrap", marginTop: 12 }}>{person.notes}</p>}
          <div style={{ marginTop: 12 }}>
            <LinkedinField personId={person.id} url={person.linkedinUrl} />
          </div>
        </Panel>

        <Panel id="suivi" title="Suivi" span={6}>
          <ul className="list" style={{ gap: 8 }}>
            <li className="row">
              <span className="muted">Dernier échange</span>
              <span>{formatAgo(person.lastInteractionAt)}</span>
            </li>
            <li className="row">
              <span className="muted">Prendre des nouvelles</span>
              <span>
                {person.keepInTouchDays ? `tous les ${person.keepInTouchDays} jours` : "pas de rappel"}
                {dueOn && (
                  <span className="mono tiny muted"> · {dueOn <= today ? "à relancer" : `prochain rappel ${formatDay(dueOn)}`}</span>
                )}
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
          </ul>
          <hr className="divider" />
          <MessageSuggestion personId={person.id} defaultOccasion={birthday && birthday.inDays <= 1 ? "birthday" : "keep_in_touch"} />
        </Panel>

        <Panel id="echanges" title="Échanges" aside={<b>{past.length}</b>} span={8}>
          {upcoming.length > 0 && (
            <>
              <p className="lbl tiny">À venir</p>
              <ul className="list" style={{ gap: 6, marginBottom: 12 }}>
                {upcoming.map((x) => (
                  <li key={x.id} className="row">
                    <span>
                      <span className="chip">{INTERACTION_KINDS[x.kind]}</span>{" "}
                      {x.source ? <Link href={sourceHref(x.source.kind, x.source.id)}>{x.source.title}</Link> : x.note}
                    </span>
                    <span className="mono tiny muted">{formatDateTime(x.occurredAt)}</span>
                  </li>
                ))}
              </ul>
            </>
          )}
          {past.length === 0 ? (
            <Empty>Aucun échange connu : les mails et rendez-vous avec ses adresses apparaissent ici d&apos;eux-mêmes.</Empty>
          ) : (
            <ul className="list" style={{ gap: 6 }}>
              {past.map((x) => (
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
          )}
          <hr className="divider" />
          <InteractionForm personId={person.id} />
        </Panel>

        <Panel id="rendez-vous" title="Rendez-vous" aside={<b>{events.upcoming.length}</b>} span={6}>
          <div className="stack">
            {events.upcoming.length === 0 && events.past.length === 0 ? (
              <Empty>Aucun rendez-vous où cette personne est invitée ou reliée.</Empty>
            ) : (
              <ul className="list" style={{ gap: 4 }}>
                {[...events.upcoming, ...events.past].map((e) => (
                  <li key={`${e.id}-${e.start.toISOString()}`} className="row">
                    <Link href={`/agenda/evenements/${e.id}`}>{e.title}</Link>
                    <span className="mono tiny muted">
                      {e.allDay ? formatDayLong(localDate(e.start)) : formatDateTime(e.start)} · {e.how}
                    </span>
                  </li>
                ))}
              </ul>
            )}
            <PersonEventForm
              personId={person.id}
              firstName={person.givenName ?? person.displayName}
              defaultContext={circleContext}
              contexts={contexts.filter((c) => !c.archived_at).map((c) => ({ id: c.id, label: c.label }))}
              today={today}
            />
          </div>
        </Panel>

        <Panel id="taches" title="Tâches ouvertes" aside={<b>{openTasks.length}</b>} span={4}>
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

        <Panel id="relations" title="Relations" aside={<b>{relationships.length}</b>} span={6}>
          {relationships.length === 0 ? (
            <Empty>Aucune relation enregistrée.</Empty>
          ) : (
            <ul className="list" style={{ gap: 6 }}>
              {relationships.map((r) => (
                <li key={r.id} className="row">
                  <span>
                    <span className="chip">{RELATIONSHIP_KINDS[r.kind]}</span> <Link href={`/contacts/${r.other.id}`}>{r.other.name}</Link>
                    {r.label && <span className="soft"> · {r.label}</span>}
                  </span>
                  <RemoveRelationshipButton id={r.id} name={r.other.name} />
                </li>
              ))}
            </ul>
          )}
          <hr className="divider" />
          <RelationshipForm personId={person.id} />
        </Panel>

        <Panel id="liens" title="Liens" aside={<b>{links.length}</b>} span={6}>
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

        {/* Plan unique 35 : cercles (ils rangent ses rendez-vous) et projets où la fiche apparaît. */}
        <Panel id="cercles" title="Cercles et projets" aside={<b>{projects.length}</b>} span={6}>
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

        {/* Plan unique 35 : ce qui est arrivé à la fiche (création, modifications, envois, fusions), sans son contenu. */}
        <Panel id="historique" title="Historique de la fiche" aside={<b>{history.length}</b>} span={6}>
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
          <p className="tiny muted" style={{ marginTop: 8 }}>
            <Link href="/contacts/doublons">Chercher des doublons →</Link>
          </p>
        </Panel>
      </div>

      <details className="panel">
        <summary className="lbl" style={{ cursor: "pointer" }}>
          <span>Modifier la fiche</span>
        </summary>
        <div style={{ marginTop: 12 }} className="stack">
          <PersonForm
            person={{
              id: person.id,
              givenName: person.givenName,
              familyName: person.familyName,
              organization: person.organization,
              jobTitle: person.jobTitle,
              emails: person.emails,
              phones: person.phones,
              birthday: person.birthday,
              notes: person.notes,
              contextId: person.contextId,
              tags: person.tags,
              important: person.important,
              keepInTouchDays: person.keepInTouchDays,
              giftIdeas: person.giftIdeas,
              customFields: person.customFields,
            }}
            contexts={contexts.map((c) => ({ id: c.id, label: c.label }))}
            icloudAvailable={person.source === "icloud"}
            syncedEditable={person.editable}
          />
          <hr className="divider" />
          <DeletePersonButton id={person.id} name={person.displayName} icloud={person.source === "icloud"} />
        </div>
      </details>
    </div>
  );
}
