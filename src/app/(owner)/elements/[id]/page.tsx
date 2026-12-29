import Link from "@/components/link";
import { SourceLinks } from "@/components/transform/source-links";
import { notFound, redirect } from "next/navigation";
import { formatDateTime } from "@/components/format";
import { ContextChip, Empty, Panel } from "@/components/hud";
import { LinkManager } from "@/components/items/link-manager";
import { EVENT_LABELS, isEventType } from "@/lib/events/catalog";
import { listEvents } from "@/lib/events/events";
import { getItem } from "@/lib/items/items";
import { kindLabel } from "@/lib/items/kinds";
import { getLearning } from "@/domains/objectives/learning";
import { listLinks } from "@/lib/items/links";
import { RELATIONS, RELATION_IDS } from "@/lib/items/relations";
import { getCalendarEvent } from "@/domains/calendar/events";
import { getOrganization } from "@/domains/crm/organizations";
import { getPerson } from "@/domains/crm/people";
import { getDocument } from "@/domains/documents/documents";
import { getTransaction } from "@/domains/finances/overview";
import { getProject } from "@/domains/tasks/projects";
import { getTask } from "@/domains/tasks/tasks";
import { getBucketItem } from "@/domains/halloffame/bucket";
import { getTicket } from "@/domains/halloffame/tickets";
import { getTrophy } from "@/domains/halloffame/trophies";
import { getPlace } from "@/domains/travel/places";
import { getTrip } from "@/domains/travel/trips";
import { getPool } from "@/server/runtime";
import { requireOwnerPage } from "@/server/session";
import { getNote } from "@/domains/notes/notes";
import { getSpace } from "@/domains/homestead/spaces";
import { getBook } from "@/domains/inventory/books";
import { getProperty } from "@/domains/finances/properties";
import { getIssue } from "@/domains/finances/property-issues";
import { getObject } from "@/domains/inventory/objects";

export const metadata = { title: "Élément" };

/**
 * Fiche générique d'un élément : ce que le socle sait de lui (type, contexte,
 * origine, métadonnées), ses liens dans les deux sens et son historique. Les
 * modules métier auront leurs propres fiches ; celle-ci reste la vue commune.
 */
export default async function ItemPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ brut?: string }>;
}) {
  await requireOwnerPage();
  const { id } = await params;
  const { brut } = await searchParams;
  const pool = getPool();
  const item = await getItem(pool, id);
  if (!item) notFound();
  // Un élément qui a sa fiche métier (tâche, projet, événement, contact…) s'y ouvre ; « ?brut=1 » garde la fiche générique (historique).
  if (!item.archived_at && brut !== "1") {
    if (item.kind === "task" && (await getTask(pool, id))) redirect(`/taches/${id}`);
    if (item.kind === "project" && (await getProject(pool, id))) redirect(`/taches/projets/${id}`);
    if (item.kind === "event" && (await getCalendarEvent(pool, id))) redirect(`/agenda/evenements/${id}`);
    if (item.kind === "mail") redirect(`/mails/${id}`);
    // Un élément créé avant son module (données de démonstration) n'a pas de fiche : la fiche générique le montre.
    if (item.kind === "person" && (await getPerson(pool, id))) redirect(`/contacts/${id}`);
    if (item.kind === "organization" && (await getOrganization(pool, id))) redirect(`/contacts/organisations/${id}`);
    if (item.kind === "document" && (await getDocument(pool, id))) redirect(`/documents/${id}`);
    if (item.kind === "transaction" && (await getTransaction(pool, id))) redirect(`/finances/transactions/${id}`);
    if (item.kind === "property" && (await getProperty(pool, id))) redirect(`/finances/biens/${id}`);
    if (item.kind === "property_issue") {
      const issue = await getIssue(pool, id);
      if (issue) redirect(`/finances/biens/${issue.propertyId}/problemes/${id}`);
    }
    if (item.kind === "finance_goal") redirect(`/objectifs/finance#objectif-${id}`);
    if (item.kind === "career_goal") redirect(`/objectifs/carriere#objectif-${id}`);
    if (item.kind === "learning" && (await getLearning(pool, id))) redirect(`/objectifs/perso/apprendre/${id}`);
    // Un élément de santé n'a pas de fiche à lui : son contenu ne se lit que dans la zone santé.
    if (item.kind === "health_record") redirect("/sante/dossier");
    // Lot 6 : voyages, lieux, billets, trophées, objectifs.
    if (item.kind === "trip" && (await getTrip(pool, id))) redirect(`/voyages/${id}`);
    if (item.kind === "place" && (await getPlace(pool, id))) redirect(`/voyages/lieux#lieu-${id}`);
    if (item.kind === "ticket" && (await getTicket(pool, id))) redirect(`/hall-of-fame/billets#billet-${id}`);
    if (item.kind === "trophy" && (await getTrophy(pool, id))) redirect(`/hall-of-fame#trophee-${id}`);
    if (item.kind === "goal" && (await getBucketItem(pool, id))) redirect("/hall-of-fame/bucket-list");
    if (item.kind === "goal" && item.metadata.module === "hall-of-fame") redirect("/hall-of-fame/objectifs");
    if (item.kind === "goal" && item.metadata.module === "sport") redirect("/sport/progres");
    // Lot 7 : notes, citations, Homestead.
    if (item.kind === "note" && (await getNote(pool, id))) redirect(`/notes/${id}`);
    if (item.kind === "quote") redirect("/notes/citations");
    if (item.kind === "plant") redirect("/homestead/potager");
    if (item.kind === "land_listing") redirect("/homestead/terrains");
    if (item.kind === "homestead_item" && item.metadata.sub === "space" && (await getSpace(pool, id))) redirect(`/homestead/espaces/${id}`);
    if (item.kind === "homestead_item" && item.metadata.sub === "element") redirect("/homestead#elements");
    // Lot 8 : inventaire.
    if (item.kind === "book" && (await getBook(pool, id))) redirect(`/inventaire/livres/${id}`);
    if (item.kind === "object" && (await getObject(pool, id))) redirect(`/inventaire/objets/${id}`);
    if (item.kind === "wish") redirect("/inventaire/wishlist");
  }
  const [links, history] = await Promise.all([listLinks(pool, id), listEvents(pool, { itemId: id, limit: 20 })]);
  const metadataEntries = Object.entries(item.metadata);

  return (
    <div className="stack">
      <div>
        <p className="mono tiny muted">
          <Link href="/">Cockpit</Link> / {kindLabel(item.kind)}
        </p>
        <h1 className="page-title detail-title">{item.title}</h1>
        <div className="cluster">
          <span className="chip">{kindLabel(item.kind)}</span>
          {item.context_label && <ContextChip label={item.context_label} color={item.context_color} />}
          {item.archived_at && <span className="chip">Archivé</span>}
        </div>
      </div>
      <div className="g">
        <Panel id="detail" title="Détail" span={6}>
          {item.summary ? <p style={{ whiteSpace: "pre-wrap", marginBottom: 14 }}>{item.summary}</p> : <Empty>Pas de résumé.</Empty>}
          <ul className="list" style={{ gap: 8, marginTop: 14 }}>
            <li className="row">
              <span className="muted">Origine</span>
              <span className="mono tiny">{item.source}</span>
            </li>
            {item.occurred_at && (
              <li className="row">
                <span className="muted">Date</span>
                <span className="mono tiny">{formatDateTime(item.occurred_at)}</span>
              </li>
            )}
            <li className="row">
              <span className="muted">Créé</span>
              <span className="mono tiny">{formatDateTime(item.created_at)}</span>
            </li>
            <li className="row">
              <span className="muted">Modifié</span>
              <span className="mono tiny">{formatDateTime(item.updated_at)}</span>
            </li>
            {metadataEntries.map(([key, value]) => (
              <li key={key} className="row">
                <span className="muted">{key}</span>
                <span className="mono tiny">{typeof value === "object" ? JSON.stringify(value) : String(value)}</span>
              </li>
            ))}
          </ul>
        </Panel>
        <Panel id="liens" title="Liens" aside={<b>{links.length}</b>} span={6}>
          <SourceLinks itemId={item.id} only="messages" />
          <LinkManager
            itemId={item.id}
            links={links.map((l) => ({
              linkId: l.linkId,
              label: l.label,
              item: { id: l.item.id, title: l.item.title, kind: l.item.kind, archived: l.item.archived },
            }))}
            relations={RELATION_IDS.map((r) => ({ id: r, label: RELATIONS[r].label }))}
          />
        </Panel>
        <Panel id="historique" title="Historique" span={12}>
          {history.length === 0 ? (
            <Empty>Aucun événement.</Empty>
          ) : (
            <ol className="log">
              {history.map((e) => (
                <li key={e.id}>
                  <span className="muted">{formatDateTime(e.occurred_at)}</span>
                  <span className="acc">{isEventType(e.type) ? EVENT_LABELS[e.type] : e.type}</span>
                  <span className="muted">{e.actor}</span>
                </li>
              ))}
            </ol>
          )}
        </Panel>
      </div>
    </div>
  );
}
