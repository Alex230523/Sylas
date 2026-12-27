import Link from "@/components/link";
import { SourceLinks } from "@/components/transform/source-links";
import { notFound } from "next/navigation";
import { formatDateTime } from "@/components/format";
import { Empty, Panel } from "@/components/hud";
import { NoteActions } from "@/components/notes/note-forms";
import { NoteEditor } from "@/components/notes/note-editor";
import { NoteGraphView } from "@/components/notes/note-graph";
import { listContexts } from "@/lib/contexts/contexts";
import { ITEM_KINDS, kindLabel } from "@/lib/items/kinds";
import { getItem } from "@/lib/items/items";
import { listLinks } from "@/lib/items/links";
import { SUGGESTED_CATEGORIES } from "@/domains/notes/format";
import { localGraph } from "@/domains/notes/graph-format";
import { noteGraph } from "@/domains/notes/graph";
import { backlinks, getNote, noteCategories } from "@/domains/notes/notes";
import { getPool } from "@/server/runtime";
import { requireOwnerPage } from "@/server/session";

export const metadata = { title: "Note" };

const MEMO_STATUS = {
  pending: "Compte rendu en cours de rédaction (quelques minutes).",
  summarized: "Compte rendu rédigé par Claude, tâches proposées dans l'Assistant.",
  failed: "Le compte rendu n'a pas pu être rédigé.",
} as const;

/**
 * Une note (lot 7) : l'éditeur à blocs, puis ce qui la relie au reste de
 * SYLAS — la réunion, les éléments qu'elle mentionne, les notes qui la
 * mentionnent (rétroliens).
 */
export default async function NotePage({ params }: { params: Promise<{ id: string }> }) {
  await requireOwnerPage();
  const { id } = await params;
  const pool = getPool();
  const note = await getNote(pool, id);
  if (!note) notFound();
  const [links, incoming, categories, event, graph, contexts] = await Promise.all([
    listLinks(pool, id),
    backlinks(pool, id),
    noteCategories(pool),
    note.eventId ? getItem(pool, note.eventId) : Promise.resolve(undefined),
    note.isTemplate ? Promise.resolve(null) : noteGraph(pool),
    listContexts(pool),
  ]);
  // Le graphe local : la note, ses voisines et les voisines de ses voisines (ADR 0041).
  const local = graph ? localGraph(graph, note.id, 2) : null;
  const mentions = links.filter((l) => l.relation === "mentions" && l.outgoing && !l.item.archived);
  const others = links.filter((l) => l.relation !== "mentions" && !l.item.archived && l.item.id !== note.eventId);
  const allCategories = [...new Set([...categories.map((c) => c.name), ...SUGGESTED_CATEGORIES])];

  return (
    <div className="stack">
      <p className="mono tiny muted">
        <Link href={note.isTemplate ? "/notes/modeles" : "/notes"}>{note.isTemplate ? "Modèles" : "Notes"}</Link> /{" "}
        {note.isTemplate ? (
          "Modèle"
        ) : note.contextId && note.contextLabel ? (
          <Link href={`/notes?projet=${note.contextId}`}>{note.contextLabel}</Link>
        ) : (
          (note.category ?? "Sans catégorie")
        )}
      </p>
      <h1 className="sr">{note.title}</h1>
      <SourceLinks itemId={note.id} />
      {note.memoStatus && (
        <p className="alert" data-tone={note.memoStatus === "failed" ? "warning" : undefined} role="status">
          Mémo vocal : {MEMO_STATUS[note.memoStatus]}
        </p>
      )}
      <div className="g">
        <Panel
          id="note"
          title={note.isTemplate ? "Modèle" : "Note"}
          aside={<span className="mono tiny">Modifiée {formatDateTime(note.updatedAt)}</span>}
          span={8}
        >
          <NoteEditor
            noteId={note.id}
            initial={{ title: note.title, body: note.body, category: note.category, contextId: note.contextId }}
            categories={allCategories}
            contexts={note.isTemplate ? [] : contexts.map((c) => ({ id: c.id, label: c.label }))}
          />
        </Panel>
        <div className="stack" style={{ gridColumn: "span 4" }}>
          {event && (
            <Panel id="reunion" title="Réunion" span={12}>
              <p>
                <Link href={`/elements/${event.id}`}>{event.title}</Link>
              </p>
              {event.occurred_at && <p className="mono tiny muted">{formatDateTime(event.occurred_at)}</p>}
            </Panel>
          )}
          <Panel id="liens" title="Mentionne" aside={<b>{mentions.length}</b>} span={12}>
            {mentions.length === 0 ? (
              <Empty>Écris « [[ » dans la note pour relier un élément.</Empty>
            ) : (
              <ul className="list" style={{ gap: 6 }}>
                {mentions.map((l) => (
                  <li key={l.linkId} className="row">
                    <Link href={`/elements/${l.item.id}`}>{l.item.title}</Link>
                    <span className="mono tiny">{kindLabel(l.item.kind)}</span>
                  </li>
                ))}
              </ul>
            )}
          </Panel>
          <Panel id="retroliens" title="Rétroliens" aside={<b>{incoming.length}</b>} span={12}>
            {incoming.length === 0 ? (
              <Empty>Aucune note ne mentionne celle-ci.</Empty>
            ) : (
              <ul className="list" style={{ gap: 6 }}>
                {incoming.map((b) => (
                  <li key={b.id} className="row">
                    <Link href={`/elements/${b.id}`}>{b.title}</Link>
                    <span className="mono tiny">{kindLabel(b.kind)}</span>
                  </li>
                ))}
              </ul>
            )}
          </Panel>
          {local && local.edges.length > 0 && (
            <Panel id="graphe-local" title="Graphe local" span={12}>
              <NoteGraphView
                graph={local}
                centerId={note.id}
                compact
                kindLabels={Object.fromEntries(Object.entries(ITEM_KINDS).map(([k, v]) => [k, v.label]))}
              />
              <p className="tiny">
                <Link href="/notes/graphe">Tout le graphe</Link>
              </p>
            </Panel>
          )}
          {others.length > 0 && (
            <Panel id="autres-liens" title="Autres liens" span={12}>
              <ul className="list" style={{ gap: 6 }}>
                {others.map((l) => (
                  <li key={l.linkId} className="row">
                    <span>
                      <span className="tiny muted">{l.label} : </span>
                      <Link href={`/elements/${l.item.id}`}>{l.item.title}</Link>
                    </span>
                    <span className="mono tiny">{kindLabel(l.item.kind)}</span>
                  </li>
                ))}
              </ul>
            </Panel>
          )}
          <Panel id="actions" title="Actions" span={12}>
            <NoteActions id={note.id} pinned={note.pinned} isTemplate={note.isTemplate} memoFailed={note.memoStatus === "failed"} />
          </Panel>
        </div>
      </div>
    </div>
  );
}
