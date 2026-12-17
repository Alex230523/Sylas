import Link from "next/link";
import { formatAgo } from "@/components/format";
import { Empty } from "@/components/hud";
import { NewNote, NoteCardActions, NoteSearch } from "@/components/notes/note-forms";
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
 * Depuis le 17 décembre, des cartes plutôt qu'une longue liste, les catégories
 * en filtres, et épingler ou supprimer sans ouvrir la note.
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

  const card = (n: NoteSummary) => (
    <li key={n.id} className="note-card" data-pinned={n.pinned || undefined}>
      <div className="note-card-head">
        <Link href={`/notes/${n.id}`} className="note-card-title">
          {n.title}
        </Link>
        <NoteCardActions id={n.id} title={n.title} pinned={n.pinned} />
      </div>
      {n.excerpt && <p className="note-card-excerpt">{n.excerpt}</p>}
      <p className="note-card-meta">
        {n.pinned && <span className="chip">Épinglée</span>}
        {n.category && <span className="chip">{n.category}</span>}
        <span>
          {formatAgo(n.updatedAt)} · {n.words} mot{n.words > 1 ? "s" : ""}
          {SOURCE_LABELS[n.source] ? ` · ${SOURCE_LABELS[n.source]!}` : ""}
        </span>
      </p>
    </li>
  );
  const title = q ? `Résultats pour « ${q} »` : category ? `Catégorie « ${category} »` : "Toutes les notes";

  return (
    <div className="stack">
      <div className="notes-head">
        <div>
          <h1 className="page-title">Notes</h1>
          <p className="page-intro">
            « / » pour un bloc, « [[ » pour relier une tâche, un contact, un voyage. Les mémos vocaux arrivent ici avec leur compte rendu.
          </p>
        </div>
        <section className="notes-new" aria-label="Nouvelle note">
          <NewNote templates={templateOptions} />
        </section>
      </div>
      <section className="panel" aria-label="Chercher">
        <NoteSearch q={q} semanticAvailable={Boolean(embeddingsService())} />
      </section>
      {categories.length > 0 && (
        <nav className="note-filters" aria-label="Catégories">
          <Link href="/notes" aria-current={!category && !q ? "page" : undefined}>
            Toutes
          </Link>
          {categories.map((c) => (
            <Link
              key={c.name}
              href={`/notes?categorie=${encodeURIComponent(c.name)}`}
              aria-current={c.name === category ? "page" : undefined}
            >
              {c.name} <span className="tiny">{c.notes}</span>
            </Link>
          ))}
        </nav>
      )}
      <section className="stack" aria-labelledby="t-liste" style={{ gap: 12 }}>
        <h2 id="t-liste" className="lbl">
          <span>{title}</span>
          <b>{notes.length}</b>
        </h2>
        {notes.length === 0 ? (
          <Empty>
            {q || category ? "Aucune note ne correspond." : "Pas encore de note : crée la première, ou dicte un mémo après une réunion."}
          </Empty>
        ) : (
          <ul className="note-cards">{notes.map(card)}</ul>
        )}
      </section>
    </div>
  );
}
