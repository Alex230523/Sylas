import { DialogButton } from "@/components/add-menu";
import Link from "@/components/link";
import { notFound } from "next/navigation";
import { Empty, Panel } from "@/components/hud";
import { formatDay } from "@/components/format";
import { bookFormatOptions, bookStatusOptions } from "@/components/inventory/choices";
import { BookEdit, ImageUpload, LoanForm, LoanReturn, RemoveButton } from "@/components/inventory/forms";
import { localDate } from "@/lib/time";
import { listPeople } from "@/domains/crm/people";
import { getBook } from "@/domains/inventory/books";
import { BOOK_STATUSES, formatIsbn } from "@/domains/inventory/format";
import { listLoans } from "@/domains/inventory/loans";
import { placesOf } from "@/domains/inventory/library";
import { BOOK_GENRES } from "@/domains/inventory/library-format";
import { SITES } from "@/domains/homestead/plan-format";
import { getPool } from "@/server/runtime";
import { requireOwnerPage } from "@/server/session";

export const metadata = { title: "Livre" };

/** Un livre : fiche, couverture, état de lecture et note, prêts. */
export default async function BookPage({ params }: { params: Promise<{ id: string }> }) {
  await requireOwnerPage();
  const { id } = await params;
  const pool = getPool();
  const book = await getBook(pool, id);
  if (!book) notFound();
  const [loans, people, places] = await Promise.all([
    listLoans(pool, { itemId: id }),
    listPeople(pool, { sort: "name" }),
    placesOf(pool, id),
  ]);
  const open = loans.find((l) => !l.returnedOn);
  const today = localDate();

  return (
    <div className="stack">
      <div>
        <p className="mono tiny muted">
          <Link href="/inventaire/bibliotheque">Bibliothèque</Link> / {BOOK_STATUSES[book.status]}
        </p>
        <h1 className="page-title detail-title">{book.title}</h1>
        <p className="soft">
          {book.authors.join(", ") || "Auteur inconnu"}
          {book.publisher ? ` · ${book.publisher}` : ""}
          {book.publishedYear ? ` · ${book.publishedYear}` : ""}
          {book.isbn13 ? <span className="mono tiny"> · ISBN {formatIsbn(book.isbn13)}</span> : null}
        </p>
      </div>
      <div className="g">
        <Panel id="fiche" title="Fiche" span={8}>
          <BookEdit
            book={{
              id: book.id,
              title: book.title,
              authors: book.authors,
              isbn13: book.isbn13,
              publisher: book.publisher,
              publishedYear: book.publishedYear,
              pages: book.pages,
              format: book.format,
              status: book.status,
              rating: book.rating,
              startedOn: book.startedOn,
              finishedOn: book.finishedOn,
              shelf: book.shelf,
              notes: book.notes,
              genre: book.genre,
              binding: book.binding,
              heightCm: book.heightCm,
              thicknessMm: book.thicknessMm,
            }}
            statuses={bookStatusOptions}
            formats={bookFormatOptions}
          />
        </Panel>
        <Panel id="couverture" title="Couverture" span={4}>
          <div className="stack">
            {book.hasCover ? (
              // eslint-disable-next-line @next/next/no-img-element -- image servie par SYLAS
              <img
                className="cover"
                src={`/api/inventaire/livres/${book.id}/couverture`}
                alt={`Couverture de « ${book.title} »`}
                width={160}
                height={240}
              />
            ) : (
              <Empty>Pas de couverture.</Empty>
            )}
            <ImageUpload path={`/api/inventaire/livres/${book.id}/couverture`} label="Changer la couverture" hasImage={book.hasCover} />
          </div>
        </Panel>
        <Panel id="emplacements" title="Emplacements" span={8}>
          {book.format !== "paper" || book.status === "wishlist" ? (
            <p className="tiny muted">Seuls les livres papier que tu possèdes se rangent sur une étagère.</p>
          ) : (
            <ul className="list" style={{ gap: 6 }}>
              {(["home", "homestead"] as const).map((site) => {
                const place = places.find((p) => p.site === site);
                return (
                  <li key={site} className="row">
                    <span className="inline-links">
                      <b>{SITES[site]}</b> :{" "}
                      {place ? (
                        <>
                          <Link href={`/inventaire/bibliotheque/meuble/${place.furnitureId}`}>{place.furnitureName}</Link>
                          {place.roomName ? ` (${place.roomName})` : ""} · {place.shelf}, rang {place.position + 1}
                        </>
                      ) : (
                        <span className="muted">pas encore rangé</span>
                      )}
                    </span>
                    {!place && (
                      <Link className="tiny" href={`/inventaire/bibliotheque?maison=${site}#a-ranger`}>
                        Ranger
                      </Link>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
          {book.genreProposal && !book.genre && (
            <p className="tiny muted" style={{ marginTop: 8 }}>
              Genre proposé : {BOOK_GENRES[book.genreProposal]} — à valider dans la{" "}
              <Link href="/inventaire/bibliotheque#genres">bibliothèque</Link>.
            </p>
          )}
        </Panel>
        <Panel id="pret" title="Prêt" span={8}>
          {open ? (
            <div className="cluster">
              <span>
                {open.direction === "out" ? `Prêté à ${open.personName}` : `Emprunté à ${open.personName}`} le {formatDay(open.lentOn)}
                {open.dueOn ? `, retour prévu le ${formatDay(open.dueOn)}` : ""}.
              </span>
              <LoanReturn loanId={open.id} label={book.title} />
            </div>
          ) : (
            <DialogButton label="Noter un prêt" title="Noter un prêt" subtitle={book.title} wide>
              <LoanForm itemId={book.id} people={people.map((p) => ({ id: p.id, label: p.displayName }))} today={today} />
            </DialogButton>
          )}
          {loans.filter((l) => l.returnedOn).length > 0 && (
            <p className="tiny soft" style={{ marginTop: 8 }}>
              Déjà prêté :{" "}
              {loans
                .filter((l) => l.returnedOn)
                .map((l) => `${l.personName} (${formatDay(l.lentOn)})`)
                .join(", ")}
            </p>
          )}
        </Panel>
        <Panel id="actions" title="Actions" span={4}>
          <RemoveButton
            path={`/api/inventaire/livres/${book.id}`}
            label="Retirer le livre"
            confirm="Retirer ce livre de la bibliothèque ?"
            then="/inventaire/bibliotheque"
          />
        </Panel>
      </div>
    </div>
  );
}
