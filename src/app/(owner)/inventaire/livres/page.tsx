import Link from "next/link";
import { Empty, Panel } from "@/components/hud";
import { formatDay } from "@/components/format";
import { bookFormatOptions, bookStatusOptions } from "@/components/inventory/choices";
import { BookAdd, BookStatusButton } from "@/components/inventory/forms";
import { InventoryTabs } from "@/components/notes/tabs";
import { listBooks } from "@/domains/inventory/books";
import { BOOK_STATUS_IDS, BOOK_STATUSES, type BookStatus } from "@/domains/inventory/format";
import { getPool } from "@/server/runtime";
import { requireOwnerPage } from "@/server/session";

export const metadata = { title: "Livres" };

/**
 * Bibliothèque (lot 8) : ajouter un livre en scannant son code-barres (ou en
 * tapant l'ISBN, ou à la main), les livres par état, et la recherche par
 * titre, auteur ou ISBN.
 */
export default async function BooksPage({ searchParams }: { searchParams: Promise<{ etat?: string; q?: string }> }) {
  await requireOwnerPage();
  const search = await searchParams;
  const status = BOOK_STATUS_IDS.find((s) => s === search.etat);
  const q = search.q?.trim().slice(0, 200) || undefined;
  const books = await listBooks(getPool(), { status, q });

  return (
    <div className="stack">
      <div>
        <h1 className="page-title">Livres</h1>
        <p className="page-intro">Scanne le code-barres au dos d&apos;un livre : SYLAS remplit la fiche et la couverture.</p>
      </div>
      <InventoryTabs current="/inventaire/livres" />
      <div className="g">
        <Panel id="ajouter" title="Ajouter un livre" span={4}>
          <BookAdd statuses={bookStatusOptions} formats={bookFormatOptions} />
        </Panel>
        <Panel
          id="bibliotheque"
          title={q ? `Résultats pour « ${q} »` : status ? BOOK_STATUSES[status] : "Bibliothèque"}
          aside={<b>{books.length}</b>}
          span={8}
        >
          <form className="cluster" role="search" action="/inventaire/livres">
            <label className="field" style={{ flex: "1 1 220px" }}>
              <span>Chercher (titre, auteur, ISBN)</span>
              <input className="input" name="q" type="search" defaultValue={q ?? ""} maxLength={200} />
            </label>
            <label className="field">
              <span>État</span>
              <select className="select" name="etat" defaultValue={status ?? ""}>
                <option value="">Tous</option>
                {BOOK_STATUS_IDS.map((s) => (
                  <option key={s} value={s}>
                    {BOOK_STATUSES[s]}
                  </option>
                ))}
              </select>
            </label>
            <button type="submit" className="btn">
              Filtrer
            </button>
          </form>
          {books.length === 0 ? (
            <Empty>
              {q || status ? "Aucun livre ne correspond." : "Pas encore de livre : scanne le premier, ou importe ta bibliothèque Notion."}
            </Empty>
          ) : (
            <ul className="shelf">
              {books.map((b) => (
                <li key={b.id}>
                  {b.hasCover ? (
                    // eslint-disable-next-line @next/next/no-img-element -- image servie par SYLAS, taille fixe
                    <img src={`/api/inventaire/livres/${b.id}/couverture`} alt="" width={56} height={84} loading="lazy" />
                  ) : (
                    <span className="cover-placeholder" aria-hidden="true">
                      {b.title.slice(0, 1)}
                    </span>
                  )}
                  <div className="stack" style={{ gap: 4 }}>
                    <Link href={`/inventaire/livres/${b.id}`}>{b.title}</Link>
                    <span className="tiny soft">{b.authors.join(", ") || "Auteur inconnu"}</span>
                    <span className="mono tiny muted">
                      {BOOK_STATUSES[b.status as BookStatus].toUpperCase()}
                      {b.rating ? ` · ${"★".repeat(b.rating)}` : ""}
                      {b.finishedOn ? ` · FINI ${formatDay(b.finishedOn).toUpperCase()}` : ""}
                      {b.loanedTo ? ` · PRÊTÉ À ${b.loanedTo.toUpperCase()}` : ""}
                    </span>
                    <div className="cluster">
                      {b.status === "to_read" && <BookStatusButton id={b.id} status="reading" label="Je commence" title={b.title} />}
                      {b.status === "reading" && <BookStatusButton id={b.id} status="read" label="Fini" title={b.title} />}
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>
    </div>
  );
}
