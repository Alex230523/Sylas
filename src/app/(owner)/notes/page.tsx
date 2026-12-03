import Link from "next/link";
import { formatAgo } from "@/components/format";
import { Empty, Panel } from "@/components/hud";
import { NewNote, NoteSearch } from "@/components/notes/note-forms";
import { NotesTabs } from "@/components/notes/tabs";
import { embeddingsService } from "@/lib/env";
import { BUILTIN_TEMPLATES, BUILTIN_TEMPLATE_IDS } from "@/domains/notes/format";
import { listNotes, noteCategories, type NoteSummary } from "@/domains/notes/notes";
import { getPool } from "@/server/runtime";
import { requireOwnerPage } from "@/server/session";

export const metadata = { title: "Notes" };

const SOURCE_LABELS = { sylas: null, notion: "Notion", memo: "Mémo vocal" } as const;

/**
 * Notes (lot 7, ADR 0032) : la liste (épinglées d'abord), la recherche par mots
 * ou par le sens, les catégories, et une nouvelle note vide ou depuis un modèle.
 */
export default async function NotesPage({ searchParams }: { searchParams: Promise<{ q?: string; categorie?: string }> }) {
  await requireOwnerPage();
  const pool = getPool();
  const params = await searchParams;
  const q = (params.q ?? "").slice(0, 200);
  const category = (params.categorie ?? "").slice(0, 60);
  const [notes, categories, templates] = await Promise.all([
    listNotes(pool, { q: q || undefined, category: category || undefined }),
    noteCategories(pool),
    listNotes(pool, { templates: true }),
  ]);
  const templateOptions = [
    ...BUILTIN_TEMPLATE_IDS.map((id) => ({ id, label: BUILTIN_TEMPLATES[id].title })),
    ...templates.map((t) => ({ id: t.id, label: t.title })),
  ];

  const row = (n: NoteSummary) => (
    <li key={n.id} className="stack" style={{ gap: 2 }}>
      <span>
        {n.pinned && <span className="mono tiny">ÉPINGLÉE · </span>}
        <Link href={`/notes/${n.id}`}>{n.title}</Link>
        {n.category && (
          <span className="chip" style={{ marginLeft: 8 }}>
            {n.category}
          </span>
        )}
      </span>
      {n.excerpt && <span className="tiny soft">{n.excerpt}</span>}
      <span className="mono tiny muted">
        {formatAgo(n.updatedAt).toUpperCase()} · {n.words} MOT{n.words > 1 ? "S" : ""}
        {SOURCE_LABELS[n.source] ? ` · ${SOURCE_LABELS[n.source]!.toUpperCase()}` : ""}
      </span>
    </li>
  );

  return (
    <div className="stack">
      <div>
        <h1 className="page-title">Notes</h1>
        <p className="page-intro">
          Tes notes à blocs : « / » pour un bloc, « [[ » pour relier une tâche, un contact, un voyage… Les mémos vocaux arrivent ici avec
          leur compte rendu.
        </p>
      </div>
      <NotesTabs current="/notes" />
      <div className="g">
        <Panel id="chercher" title="Chercher" span={8}>
          <NoteSearch q={q} semanticAvailable={Boolean(embeddingsService())} />
        </Panel>
        <Panel id="nouvelle" title="Nouvelle note" span={4}>
          <NewNote templates={templateOptions} />
        </Panel>
        <Panel
          id="liste"
          title={q ? `Résultats pour « ${q} »` : category ? `Catégorie « ${category} »` : "Toutes les notes"}
          aside={<b>{notes.length}</b>}
          span={8}
        >
          {notes.length === 0 ? (
            <Empty>
              {q || category ? "Aucune note ne correspond." : "Pas encore de note : crée la première, ou dicte un mémo après une réunion."}
            </Empty>
          ) : (
            <ul className="list" style={{ gap: 14 }}>
              {notes.map(row)}
            </ul>
          )}
        </Panel>
        <Panel id="categories" title="Catégories" span={4}>
          {categories.length === 0 ? (
            <Empty>Aucune catégorie : donne-en une à une note.</Empty>
          ) : (
            <ul className="list" style={{ gap: 6 }}>
              {(q || category) && (
                <li>
                  <Link href="/notes">Toutes les notes</Link>
                </li>
              )}
              {categories.map((c) => (
                <li key={c.name} className="row">
                  <Link href={`/notes?categorie=${encodeURIComponent(c.name)}`} aria-current={c.name === category ? "page" : undefined}>
                    {c.name}
                  </Link>
                  <span className="mono tiny">{c.notes}</span>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>
    </div>
  );
}
