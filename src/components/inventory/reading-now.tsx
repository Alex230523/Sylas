import Link from "@/components/link";
import { formatDay } from "@/components/format";
import { Empty } from "@/components/hud";
import { BookStatusButton } from "@/components/inventory/forms";
import type { Book } from "@/domains/inventory/books";

/**
 * Les livres en cours de lecture (ADR 0074) : depuis quand, et « Fini », qui
 * note le livre « lu » à la date du jour. Le même bloc dans la Bibliothèque
 * et dans Objectifs › Perso.
 */
export function ReadingNow({ books }: { books: readonly Book[] }) {
  if (books.length === 0) {
    return (
      <Empty>
        Aucun livre en cours. Dans <Link href="/inventaire/bibliotheque?etat=to_read">Bibliothèque</Link>, « Je commence » le passe en cours
        de lecture.
      </Empty>
    );
  }
  return (
    <ul className="list" style={{ gap: 10 }}>
      {books.map((book) => (
        <li key={book.id} className="row" style={{ flexWrap: "wrap" }} data-reading={book.id}>
          <span>
            <Link href={`/inventaire/livres/${book.id}`}>{book.title}</Link>
            <span className="tiny soft">
              {book.authors.length > 0 ? ` · ${book.authors.join(", ")}` : ""}
              {book.startedOn ? ` · depuis le ${formatDay(book.startedOn)}` : ""}
            </span>
          </span>
          <span className="cluster">
            <BookStatusButton id={book.id} status="read" label="Fini" title={book.title} />
          </span>
        </li>
      ))}
    </ul>
  );
}
