import Link from "@/components/link";
import { Empty } from "@/components/hud";
import { BorrowButton } from "@/components/spaces/borrow-button";
import { listSharedBooks } from "@/domains/inventory/shared-library";
import { allowsSpace } from "@/lib/spaces";
import { withMemberScope } from "@/lib/db/member-scope";
import { getPool } from "@/server/runtime";
import { requireMemberSpace } from "@/server/session";

export const metadata = { title: "Livres" };

/**
 * Espace « Livres » d'un proche (lot 16) : la bibliothèque d'Alex, sans ses
 * notes ni ses envies. En écriture, le proche peut demander un livre
 * disponible ; Alex reçoit une tâche et prête depuis son écran des prêts.
 */
export default async function SharedBooksPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const { session, grants } = await requireMemberSpace("livres");
  const q = (await searchParams).q?.trim().slice(0, 200) || undefined;
  const books = await withMemberScope(getPool(), session.userId, (db) => listSharedBooks(db, session.userId, { q }));
  const canRequest = allowsSpace(grants, "livres", "write");

  return (
    <div className="stack">
      <div>
        <p className="tiny">
          <Link href="/proches">← Mes espaces</Link>
        </p>
        <h1 className="page-title">Livres</h1>
        <p className="page-intro">
          La bibliothèque d&apos;Alex.{canRequest ? " Un livre te tente ? Demande-le : Alex reçoit ta demande." : ""}
        </p>
      </div>
      <section className="panel" aria-labelledby="bibliotheque">
        <h2 id="bibliotheque" className="lbl">
          <span>{q ? `Résultats pour « ${q} »` : "Bibliothèque"}</span>
          <b>{books.length}</b>
        </h2>
        <form className="cluster" role="search" action="/proches/livres">
          <label className="field" style={{ flex: "1 1 220px" }}>
            <span>Chercher (titre, auteur)</span>
            <input className="input" name="q" type="search" defaultValue={q ?? ""} maxLength={200} />
          </label>
          <button type="submit" className="btn">
            Chercher
          </button>
        </form>
        {books.length === 0 ? (
          <Empty>{q ? "Aucun livre ne correspond." : "La bibliothèque est encore vide."}</Empty>
        ) : (
          <ul className="shelf" aria-label="Livres">
            {books.map((b) => (
              <li key={b.id}>
                {b.hasCover ? (
                  // eslint-disable-next-line @next/next/no-img-element -- image servie par SYLAS, taille fixe
                  <img src={`/api/espaces/livres/${b.id}/couverture`} alt="" width={56} height={84} loading="lazy" />
                ) : (
                  <span className="cover-placeholder" aria-hidden="true">
                    {b.title.slice(0, 1)}
                  </span>
                )}
                <div className="stack" style={{ gap: 4 }}>
                  <strong>{b.title}</strong>
                  <span className="tiny soft">{b.authors.join(", ") || "Auteur inconnu"}</span>
                  <span className="mono tiny muted">
                    {[b.genre, b.publishedYear, b.pages ? `${b.pages} p.` : null].filter(Boolean).join(" · ")}
                  </span>
                  <span className="tiny">{b.available ? "Disponible" : "Déjà prêté"}</span>
                  {canRequest && (b.available || b.requested) && <BorrowButton bookId={b.id} title={b.title} requested={b.requested} />}
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
