import type { Queryable } from "../../lib/db";
import { kindLabel } from "../../lib/items/kinds";
import type { GraphEdge, GraphNode, NoteGraph } from "./graph-format";

/** Au-delà, le graphe garde les notes les plus récentes (la mise en place par forces ralentit). */
export const GRAPH_MAX_NODES = 2000;

/**
 * Le graphe des notes (ADR 0041) : chaque note (hors modèles), chaque élément
 * qu'une note mentionne par un [[lien]], et les liens `mentions` entre eux.
 * Rien n'est écrit. Un élément de santé ne montre pas son titre : la vue est
 * faite pour être regardée de loin.
 */
export async function noteGraph(db: Queryable): Promise<NoteGraph> {
  const notes = (
    await db.query<{ id: string; title: string; category: string | null; pinned: boolean }>(
      `SELECT i.id, i.title, n.category, n.pinned FROM notes n JOIN items i ON i.id = n.item_id
        WHERE i.archived_at IS NULL AND NOT n.is_template
        ORDER BY i.updated_at DESC LIMIT $1`,
      [GRAPH_MAX_NODES],
    )
  ).rows;
  const truncated = notes.length === GRAPH_MAX_NODES;
  const noteIds = notes.map((n) => n.id);
  const links = (
    await db.query<{ from_id: string; to_id: string; kind: string; title: string }>(
      `SELECT l.from_item_id AS from_id, l.to_item_id AS to_id, t.kind, t.title
         FROM item_links l JOIN items t ON t.id = l.to_item_id
        WHERE l.relation = 'mentions' AND l.from_item_id = ANY($1::uuid[]) AND t.archived_at IS NULL`,
      [noteIds],
    )
  ).rows;

  const nodes = new Map<string, GraphNode>();
  for (const n of notes) nodes.set(n.id, { id: n.id, kind: "note", title: n.title, category: n.category, pinned: n.pinned, degree: 0 });
  const edges: GraphEdge[] = [];
  const seen = new Set<string>();
  for (const l of links) {
    if (!nodes.has(l.to_id)) {
      // Une note mentionnée qui n'est pas dans les 2 000 premières n'est pas ajoutée : le trait tomberait dans le vide.
      if (l.kind === "note") continue;
      nodes.set(l.to_id, {
        id: l.to_id,
        kind: l.kind,
        title: l.kind === "health_record" ? kindLabel(l.kind) : l.title,
        category: null,
        pinned: false,
        degree: 0,
      });
    }
    // A → B et B → A ne font qu'un trait.
    const key = l.from_id < l.to_id ? `${l.from_id}|${l.to_id}` : `${l.to_id}|${l.from_id}`;
    if (seen.has(key)) continue;
    seen.add(key);
    edges.push({ from: l.from_id, to: l.to_id });
    nodes.get(l.from_id)!.degree++;
    nodes.get(l.to_id)!.degree++;
  }
  return { nodes: [...nodes.values()], edges, truncated };
}
