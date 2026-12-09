import { NoteGraphView } from "@/components/notes/note-graph";
import { NotesTabs } from "@/components/notes/tabs";
import { ITEM_KINDS } from "@/lib/items/kinds";
import { noteGraph } from "@/domains/notes/graph";
import { getPool } from "@/server/runtime";
import { requireOwnerPage } from "@/server/session";

export const metadata = { title: "Graphe des notes" };
export const dynamic = "force-dynamic";

/** Les notes en boules, reliées par leurs [[liens]] (ADR 0041). */
export default async function NoteGraphPage() {
  await requireOwnerPage();
  const graph = await noteGraph(getPool());
  return (
    <div className="stack">
      <div>
        <h1 className="page-title">Graphe des notes</h1>
        <p className="page-intro">
          Chaque note est une boule, chaque « [[lien]] » un trait : une note très reliée est plus grosse. Survole une boule pour voir ses
          voisines, clique pour l&apos;ouvrir ; glisse pour déplacer, molette ou deux doigts pour zoomer.
        </p>
      </div>
      <NotesTabs current="/notes/graphe" />
      <NoteGraphView graph={graph} kindLabels={Object.fromEntries(Object.entries(ITEM_KINDS).map(([k, v]) => [k, v.label]))} />
    </div>
  );
}
