import Link from "@/components/link";
import type { CSSProperties } from "react";
import { formatAgo } from "@/components/format";
import { Empty, LinkButton } from "@/components/hud";
import { NewNote, NoteCardActions, NoteSearch } from "@/components/notes/note-forms";
import { embeddingsService } from "@/lib/env";
import { BUILTIN_TEMPLATES, BUILTIN_TEMPLATE_IDS } from "@/domains/notes/format";
import { listContexts } from "@/lib/contexts/contexts";
import { listNotes, noteCategories, noteContexts, type NoteSummary } from "@/domains/notes/notes";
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
export default async function NotesPage({ searchParams }: { searchParams: Promise<{ q?: string; categorie?: string; projet?: string }> }) {
  await requireOwnerPage();
  const pool = getPool();
  const params = await searchParams;
  const q = (params.q ?? "").slice(0, 200);
  const category = (params.categorie ?? "").slice(0, 60);
  const project = /^[a-z0-9]+(-[a-z0-9]+)*$/.test(params.projet ?? "") ? params.projet!.slice(0, 60) : "";
  const [notes, categories, templates, projects, contexts] = await Promise.all([
    listNotes(pool, { q: q || undefined, category: category || undefined, contextId: project || undefined }),
    noteCategories(pool),
    listNotes(pool, { templates: true }),
    noteContexts(pool),
    listContexts(pool),
  ]);
  const projectLabel = projects.find((p) => p.id === project)?.label ?? contexts.find((c) => c.id === project)?.label;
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
        {n.contextLabel && (
          <span className="chip" data-color="" style={{ "--chip": n.contextColor ?? undefined } as CSSProperties}>
            {n.contextLabel}
          </span>
        )}
        {n.category && <span className="chip">{n.category}</span>}
        <span>
          {formatAgo(n.updatedAt)} · {n.words} mot{n.words > 1 ? "s" : ""}
          {SOURCE_LABELS[n.source] ? ` · ${SOURCE_LABELS[n.source]!}` : ""}
        </span>
      </p>
    </li>
  );
  const title = q
    ? `Résultats pour « ${q} »`
    : projectLabel
      ? `Notes de ${projectLabel}`
      : category
        ? `Catégorie « ${category} »`
        : "Toutes les notes";

  return (
    <div className="stack">
      <div className="notes-head">
        <div>
          <h1 className="page-title">Notes</h1>
          <p className="page-intro">
            « / » pour un bloc, « [[ » pour relier une tâche, un contact, un voyage. Les mémos vocaux arrivent ici avec leur compte rendu.
          </p>
          <LinkButton href="/reglages/notes" icon="settings">
            Réglages
          </LinkButton>
        </div>
        <section className="notes-new" aria-label="Nouvelle note">
          <NewNote
            templates={templateOptions}
            contexts={contexts.map((c) => ({ id: c.id, label: c.label }))}
            defaultContextId={project || null}
          />
        </section>
      </div>
      {/* Style Givre (lot 3C) : le classement à droite sur ordinateur, au-dessus de la liste sur téléphone (il vient donc d'abord). */}
      <div className="notes-layout">
        <aside className="notes-side" aria-label="Classement">
          {projects.length > 0 && (
            <section className="panel" aria-labelledby="n-projets">
              <h2 id="n-projets" className="lbl">
                <span>Projets</span>
              </h2>
              <nav className="note-filters" aria-labelledby="n-projets">
                <Link href="/notes" aria-current={!project && !category && !q ? "page" : undefined}>
                  Tous les projets
                </Link>
                {projects.map((p) => (
                  <Link
                    key={p.id}
                    href={`/notes?projet=${p.id}`}
                    aria-current={p.id === project ? "page" : undefined}
                    style={{ "--chip": p.color } as CSSProperties}
                    data-color=""
                  >
                    {p.label} <span className="tiny">{p.notes}</span>
                  </Link>
                ))}
              </nav>
            </section>
          )}
          {categories.length > 0 && (
            <section className="panel" aria-labelledby="n-categories">
              <h2 id="n-categories" className="lbl">
                <span>Catégories</span>
              </h2>
              <nav className="note-filters" aria-labelledby="n-categories">
                <Link href="/notes" aria-current={!category && !q && !project ? "page" : undefined}>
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
            </section>
          )}
        </aside>
        <div className="stack notes-main">
          <section className="panel" aria-label="Chercher">
            <NoteSearch q={q} semanticAvailable={Boolean(embeddingsService())} />
          </section>
          <section className="stack" aria-labelledby="t-liste" style={{ gap: 12 }}>
            <h2 id="t-liste" className="lbl">
              <span>{title}</span>
              <b>{notes.length}</b>
            </h2>
            {notes.length === 0 ? (
              <Empty>
                {q || category || project
                  ? "Aucune note ne correspond."
                  : "Pas encore de note : crée la première, ou dicte un mémo après une réunion."}
              </Empty>
            ) : (
              <ul className="note-cards">{notes.map(card)}</ul>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
